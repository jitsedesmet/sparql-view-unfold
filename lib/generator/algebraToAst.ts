import { toAst12Builder } from '@traqula/algebra-sparql-1-2';
import { Algebra, algebraUtils, createAstContext } from '@traqula/algebra-transformations-1-2';
import { IndirBuilder } from '@traqula/core';
import type { SparqlQuery } from '@traqula/rules-sparql-1-2';
import { AstTransformer } from '@traqula/rules-sparql-1-2';
import { collectVariableNames } from '../utils.js';

/**
 * @fileoverview Translation of algebra to a SPARQL AST that means the same on every engine.
 *
 * Traqula's `toAst` writes the binds of group keys directly below a group as `GROUP BY (expr AS ?key)` conditions.
 * SPARQL defines that form only as a BIND before the grouping, but Jena and Oxigraph do not bind `?key` where
 * aggregates read, so a key an aggregate reads is written as a BIND here.
 */

const translateGroupRule = toAst12Builder.getRule('translateGroup');
const astTransformer = new AstTransformer();

/**
 * Whether the binds of keys directly below a group have to be written as BINDs, an aggregate reading one of them.
 * @param group - The group to check
 * @returns whether they have, which they can not when a BIND would rebind a key in scope below it
 */
function writesKeyBindsAsBinds(group: Algebra.Group): boolean {
  const keys = new Set(group.variables.map(variable => variable.value));
  const keyBinds: Algebra.Extend[] = [];
  for (let operation = group.input; operation.type === Algebra.Types.EXTEND && keys.has(operation.variable.value);
    operation = operation.input) {
    keyBinds.push(operation);
  }
  const aggregatedVariableNames = collectVariableNames(astTransformer, group.aggregates);
  return keyBinds.some(keyBind => aggregatedVariableNames.has(keyBind.variable.value)) &&
    keyBinds.every(keyBind => !algebraUtils.inScopeVariables(keyBind.input)
      .some(variable => variable.value === keyBind.variable.value));
}

/** Traqula's `translateGroup`, writing the key binds as BINDs where it has to: below a join, `toAst` does. */
const translateGroupWithAggregatedKeysAsBinds: typeof translateGroupRule = {
  name: 'translateGroup',
  fun: args => (c, group) => {
    const input = writesKeyBindsAsBinds(group) ? c.algebraFactory.createJoin([ group.input ], false) : group.input;
    return translateGroupRule.fun(args)(c, { ...group, input });
  },
};

const algebraToAstTranslator = IndirBuilder.create(toAst12Builder)
  .patchRule(translateGroupWithAggregatedKeysAsBinds)
  .build();

/**
 * Translates algebra to a SPARQL 1.2 AST like Traqula's `toAst`, but writes a group key an aggregate reads as a BIND
 * rather than a `GROUP BY (expr AS ?key)` condition, which Jena and Oxigraph do not bind where aggregates read.
 * @param operation - The operation to translate, such as the result of `rewriteOperation`
 * @returns the AST, for any SPARQL 1.2 generator to print
 */
export function algebraToAst(operation: Algebra.Operation): SparqlQuery {
  return algebraToAstTranslator.algToSparql(createAstContext(), operation);
}
