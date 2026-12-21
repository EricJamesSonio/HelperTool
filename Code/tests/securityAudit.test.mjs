import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { _internals } = require('../services/security/audit.js');
const {
  scanPrismaRawCalls,
  scanCors,
  classifyNpmFailure,
  failedBackendStart,
  templateInterpolationsAreSafe,
  markupIsSanitized,
  sensitiveRe,
} = _internals;
const auditCrawl = require('../services/security/auditCrawl.js');
function ctxOf(files, mechanism = 'jwt') {
  return {
    profile: { auth: { mechanism } },
    corpus: Object.entries(files).map(([rel, text]) => ({
      rel,
      lines: text.split(/\r?\n/),
      isTest: false,
    })),
  };
}

describe('Prisma raw-query analysis', () => {
  it('ignores a constant DROP statement', () => {
    const out = scanPrismaRawCalls(ctxOf({ 'seeds/drop.ts': "await db.$executeRawUnsafe('DROP SCHEMA public CASCADE');" }));
    assert.equal(out.length, 0);
  });

  it('ignores a parameterized statement across lines', () => {
    const source = [
      'await tx.$executeRawUnsafe(',
      "  'UPDATE \"GradeTemplate\" SET \"name\" = $1 WHERE id = $2',",
      '  name,',
      '  id,',
      ');',
    ].join('\n');
    const out = scanPrismaRawCalls(ctxOf({ 'grade-template.service.ts': source }));
    assert.equal(out.length, 0);
  });

  it('flags a template literal that interpolates a value', () => {
    const out = scanPrismaRawCalls(ctxOf({ 'unsafe.ts': 'await tx.$executeRawUnsafe(`DELETE FROM ${table}`);' }));
    assert.equal(out.length, 1);
    assert.equal(out[0].severity, 'high');
    assert.equal(out[0].confidence, 'confirmed');
  });

  it('resolves a constant variable', () => {
    const source = ["const sql = 'DROP SCHEMA public CASCADE';", 'await db.$executeRawUnsafe(sql);'].join('\n');
    const out = scanPrismaRawCalls(ctxOf({ 'drop.ts': source }));
    assert.equal(out.length, 0);
  });

  it('flags an interpolated variable', () => {
    const source = ['const sql = `SELECT * FROM ${table}`;', 'await db.$queryRawUnsafe(sql);'].join('\n');
    const out = scanPrismaRawCalls(ctxOf({ 'unsafe.ts': source }));
    assert.equal(out.length, 1);
    assert.equal(out[0].confidence, 'confirmed');
  });

  it('marks an unresolved variable for review', () => {
    const out = scanPrismaRawCalls(ctxOf({ 'unsafe.ts': 'await db.$queryRawUnsafe(sql, id);' }));
    assert.equal(out.length, 1);
    assert.equal(out[0].confidence, 'review');
  });

  it('ignores a template that only interpolates a checked number', () => {
    const source = 'await tx.$executeRawUnsafe(`UPDATE x SET n = ${Number(items.length)} WHERE id = $1`, id);';
    const out = scanPrismaRawCalls(ctxOf({ 'safe.ts': source }));
    assert.equal(out.length, 0);
    assert.equal(templateInterpolationsAreSafe('SELECT * FROM x LIMIT ${Number(items.length)}'), true);
    assert.equal(templateInterpolationsAreSafe('SELECT * FROM x WHERE id = ${userId}'), false);
  });
});

describe('secret file matching', () => {
  it('ignores example and sample env files', () => {
    for (const name of [
      '.env.example',
      '.env.sample',
      '.env.template',
      '.env.dist',
      '.env.production.example',
      '.env.test.example',
      '.env.local.example',
      '.env.production.sample',
    ]) {
      assert.equal(sensitiveRe.test(name), false, name);
    }
    for (const name of ['.env', '.env.local', '.env.production']) {
      assert.equal(sensitiveRe.test(name), true, name);
    }
  });
});

describe('markup sanitizer detection', () => {
  it('suppresses dangerouslySetInnerHTML only when the HTML is sanitized', () => {
    const file = {
      lines: [
        'const legacyFormHtml = useMemo(',
        '  () => sanitizePatientFormHtml(formValue),',
        '  [formValue]',
        ');',
      ],
    };
    assert.equal(
      markupIsSanitized('<div dangerouslySetInnerHTML={{ __html: legacyFormHtml }} />', file),
      true
    );
    assert.equal(
      markupIsSanitized('<div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(html) }} />', null),
      true
    );
    assert.equal(
      markupIsSanitized('<div dangerouslySetInnerHTML={{ __html: legacyFormHtml }} />', {
        lines: ['const legacyFormHtml = formValue;'],
      }),
      false
    );
  });
});

describe('npm audit failures', () => {
  it('labels an allow-scripts config rejection as a tooling issue', () => {
    const failure = classifyNpmFailure('--allow-scripts is not allowed in project-scoped installs.');
    assert.equal(failure.code, 'config');
    assert.match(failure.message, /tooling issue/);
    assert.match(failure.message, /allowScripts/);
  });

  it('labels registry connectivity problems as offline', () => {
    const failure = classifyNpmFailure('request to https://registry.npmjs.org failed, reason: ENOTFOUND');
    assert.equal(failure.code, 'offline');
  });
});

describe('CORS analysis', () => {
  it('treats a JWT-authenticated gateway wildcard as low-risk hardening', () => {
    const source = "@WebSocketGateway({ cors: { origin: '*', credentials: true } })";
    const out = scanCors(ctxOf({ 'meeting.gateway.ts': source }, 'jwt'));
    assert.equal(out.length, 1);
    assert.equal(out[0].severity, 'low');
    assert.equal(out[0].confidence, 'review');
  });

  it('escalates a cookie-authenticated gateway wildcard with credentials', () => {
    const source = [
      "@WebSocketGateway({ cors: { origin: '*', credentials: true } })",
      'handleConnection(client) {',
      '  const session = client.handshake.headers.cookie;',
      '}',
    ].join('\n');
    const out = scanCors(ctxOf({ 'meeting.gateway.ts': source }, 'session-cookie'));
    assert.equal(out.length, 1);
    assert.equal(out[0].severity, 'medium');
    assert.equal(out[0].confidence, 'confirmed');
  });

  it('flags an HTTP wildcard with credentials as high', () => {
    const source = "app.enableCors({ origin: '*', credentials: true });";
    const out = scanCors(ctxOf({ 'main.ts': source }));
    assert.equal(out.length, 1);
    assert.equal(out[0].severity, 'high');
  });

  it('keeps an HTTP wildcard without credentials at medium', () => {
    const source = "app.enableCors({ origin: '*' });";
    const out = scanCors(ctxOf({ 'main.ts': source }));
    assert.equal(out.length, 1);
    assert.equal(out[0].severity, 'medium');
  });
});

describe('backend launch failure', () => {
  const profile = { backend: { framework: 'nestjs' } };

  it('matches the backend failure when frontend used the same command', () => {
    const out = failedBackendStart(profile, {
      started: [
        { label: 'frontend', command: 'npm run dev', url: '' },
        { label: 'backend', command: 'npm run dev', url: '' },
      ],
      failures: [
        '"npm run dev" in frontend stopped early.',
        '"npm run dev" in backend stopped early.',
      ],
    });
    assert.ok(out);
    assert.equal(out.label, 'backend');
    assert.match(out.failure, /in backend stopped early/);
    assert.ok(!/in frontend/.test(out.failure));
  });

  it('returns null when the backend answered', () => {
    const out = failedBackendStart(profile, {
      started: [{ label: 'backend', command: 'npm run dev', url: 'http://localhost:5000' }],
      failures: [],
    });
    assert.equal(out, null);
  });

  it('returns null when no backend framework was detected', () => {
    const out = failedBackendStart(
      { backend: { framework: 'unknown' } },
      {
        started: [{ label: 'backend', command: 'npm run dev', url: '' }],
        failures: ['"npm run dev" in backend stopped early.'],
      }
    );
    assert.equal(out, null);
  });
});

describe('crawl endpoint filtering', () => {
  const { isInternalEndpoint } = auditCrawl._internals;

  it('recognises framework-internal paths but keeps application APIs', () => {
    assert.equal(isInternalEndpoint('http://localhost:3000/__nextjs_source-map'), true);
    assert.equal(isInternalEndpoint('http://localhost:3000/_next/static/chunks/app.js'), true);
    assert.equal(isInternalEndpoint('http://localhost:3000/@vite/client'), true);
    assert.equal(isInternalEndpoint('http://localhost:3000/api/users'), false);
    assert.equal(isInternalEndpoint('http://localhost:5000/graphql'), false);
  });

  it('skips API exposure when the expected backend did not answer', async () => {
    const tests = auditCrawl.createTests({
      finding: (d) => Object.assign({ severity: 'medium', confidence: 'confirmed' }, d),
      outcome: (findings) => ({ status: findings.length ? 'fail' : 'pass', findings }),
      skip: (reason) => ({ status: 'skip', reason, findings: [] }),
      na: (reason) => ({ status: 'na', reason, findings: [] }),
      headerFix: (profile, name) => name,
    });
    const test = tests.find((item) => item.id === 'crawl-api-exposure');
    const out = await test.run({
      crawl: { endpoints: [] },
      backendUnavailable: '"npm run dev" in backend stopped early.',
    });
    assert.equal(out.status, 'skip');
    assert.match(out.reason, /backend was expected but did not answer/);
  });
});
