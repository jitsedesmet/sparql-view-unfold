import { describe, it } from 'vitest';
import { algebraToAst } from '../lib/generator/algebraToAst.js';
import { removeProjectionsTransformation } from '../lib/transformations/removeProjections.js';
import { createTransformationContext, parseQuery } from '../lib/transformContext.js';
import { createValidatingQueryRewriter } from './validQuery.js';

/**
 * Traqula's `toAst` writes the binds of group keys directly below a group as `GROUP BY (expr AS ?key)`, a variable Jena
 * and Oxigraph do not bind where aggregates read, so a key an aggregate reads is written as a BIND.
 */
describe('a group key an aggregate reads', () => {
  const identityRewriter = createValidatingQueryRewriter([]);
  const subSelectQuery =
    'SELECT ?c (COUNT(?c) AS ?n) WHERE { { SELECT ?c WHERE { ?i <ex://q> ?x BIND(?x AS ?c) } } } GROUP BY ?c';
  const subSelectRewritten = `SELECT ?c ( COUNT( ?c ) AS ?n ) WHERE {
  ?v_1 <ex://q> ?v_0 .
  BIND( ?v_0 AS ?c )
}
GROUP BY ?c`;

  it('is written as a BIND when removeProjections drops the sub-SELECT renaming it', async({ expect }) => {
    const rewriter = createValidatingQueryRewriter([ removeProjectionsTransformation() ]);
    expect((await rewriter.rewriteQuery(subSelectQuery)).trim()).toEqual(subSelectRewritten);
  });

  it('is written as a BIND when bound to an expression', async({ expect }) => {
    expect((await identityRewriter.rewriteQuery(
      'SELECT ?c (COUNT(?c) AS ?n) WHERE { ?s ?p ?o BIND(STR(?o) AS ?c) } GROUP BY ?c',
    )).trim()).toEqual(`SELECT ?c ( COUNT( ?c ) AS ?n ) WHERE {
  ?s ?p ?o .
  BIND( STR( ?o ) AS ?c )
}
GROUP BY ?c`);
  });

  it('is written as a BIND, with the keys it is bound to, when bound to another key', async({ expect }) => {
    expect((await identityRewriter.rewriteQuery(
      'SELECT ?a (COUNT(?a) AS ?n) WHERE { ?s ?p ?o } GROUP BY (STR(?o) AS ?b) (?b AS ?a)',
    )).trim()).toEqual(`SELECT ?a ( COUNT( ?a ) AS ?n ) WHERE {
  ?s ?p ?o .
  BIND( STR( ?o ) AS ?b )
  BIND( ?b AS ?a )
}
GROUP BY ?b ?a`);
  });

  it('stays a GROUP BY condition when in scope below its bind, where a BIND would not parse', async({ expect }) => {
    expect((await identityRewriter.rewriteQuery(
      'SELECT ?c (COUNT(?c) AS ?n) WHERE { ?s ?p ?c ; ?q ?o } GROUP BY (STR(?o) AS ?c)',
    )).trim()).toEqual(`SELECT ?c ( COUNT( ?c ) AS ?n ) WHERE {
  ?s ?p ?c .
  ?s ?q ?o .
}
GROUP BY ( STR( ?o ) AS ?c )`);
  });

  it('is written as a BIND by algebraToAst, for the algebra rewriteOperation hands back', async({ expect }) => {
    const rewriter = createValidatingQueryRewriter([ removeProjectionsTransformation() ]);
    const c = createTransformationContext({});
    const rewritten = await rewriter.rewriteOperation(parseQuery(c, subSelectQuery));
    expect(c.generator.generate(algebraToAst(rewritten)).trim()).toEqual(subSelectRewritten);
  });
});

describe('a group key no aggregate reads', () => {
  it('stays a GROUP BY condition', async({ expect }) => {
    expect((await createValidatingQueryRewriter([]).rewriteQuery(
      'SELECT ?c (COUNT(*) AS ?n) WHERE { ?s ?p ?o BIND(STR(?o) AS ?c) } GROUP BY ?c',
    )).trim()).toEqual(`SELECT ?c ( COUNT( * ) AS ?n ) WHERE {
  ?s ?p ?o .
}
GROUP BY ( STR( ?o ) AS ?c )`);
  });
});
