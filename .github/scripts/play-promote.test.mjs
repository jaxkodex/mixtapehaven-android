import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProductionRelease,
  planPromotion,
  promoteToProduction,
  selectAlphaRelease,
} from './play-promote.mjs';

function tracksWith(alphaReleases, productionReleases = []) {
  return {
    tracks: [
      ...(alphaReleases ? [{ track: 'alpha', releases: alphaReleases }] : []),
      { track: 'production', releases: productionReleases },
    ],
  };
}

function jsonResponse(body, status = 200) {
  return { ok: true, status, text: async () => '', json: async () => body };
}

function playRequest({ tracks, bundles }) {
  const calls = [];
  const request = async (url, options) => {
    const method = options.method;
    const path = url.replace(
      'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/pe.net.libre.mixtapehaven/edits',
      ''
    );
    calls.push({ method, path, body: options.body ? JSON.parse(options.body) : undefined });
    if (method === 'POST' && path === '') return jsonResponse({ id: 'edit-1' });
    if (method === 'DELETE' && path === '/edit-1') return jsonResponse({}, 204);
    if (method === 'GET' && path === '/edit-1/tracks') return jsonResponse(tracks);
    if (method === 'GET' && path === '/edit-1/bundles') return jsonResponse(bundles);
    if (method === 'PUT' && path === '/edit-1/tracks/production') return jsonResponse({});
    if (method === 'POST' && path === '/edit-1:commit') return jsonResponse({ id: 'edit-1' });
    return { ok: false, status: 404, text: async () => `unexpected ${method} ${path}` };
  };
  return { calls, request };
}

const completedAlpha = {
  name: 'alpha-abc123',
  versionCodes: ['42'],
  status: 'completed',
};

test('selects the latest completed alpha release or a requested code', () => {
  const tracks = tracksWith([
    { name: 'alpha-old', versionCodes: ['10'], status: 'completed' },
    { name: 'alpha-new', versionCodes: ['42'], status: 'completed' },
    { name: 'alpha-draft', versionCodes: ['99'], status: 'draft' },
  ]);
  assert.equal(selectAlphaRelease(tracks, null).versionCodes[0], '42');
  assert.equal(selectAlphaRelease(tracks, 10).versionCodes[0], '10');
  assert.throws(() => selectAlphaRelease(tracks, 99), /not on the completed/);
  assert.throws(() => selectAlphaRelease(tracksWith([]), null), /no completed release/);
});

test('builds full and staged production releases with the alpha commit name', () => {
  assert.deepEqual(buildProductionRelease(completedAlpha, ['42'], { rolloutPercent: 100 }), {
    name: 'prod-abc123',
    versionCodes: ['42'],
    status: 'completed',
  });
  assert.deepEqual(
    buildProductionRelease(completedAlpha, ['42'], {
      rolloutPercent: 10,
      releaseNotes: 'Fixes playback',
    }),
    {
      name: 'prod-abc123',
      versionCodes: ['42'],
      status: 'inProgress',
      userFraction: 0.1,
      releaseNotes: [{ language: 'en-US', text: 'Fixes playback' }],
    }
  );
});

test('keeps production release names within the 50-character Play limit', () => {
  const sha = 'c50e9faddab305c1d23de44852a3b5a76f704f34';
  const release = buildProductionRelease(
    { name: `alpha-${sha}`, versionCodes: ['42'], status: 'completed' },
    ['42'],
    { rolloutPercent: 100 }
  );
  assert.ok(release.name.length <= 50);
  assert.equal(release.name, `prod-${sha}`);
});

test('plans new promotions, idempotent repeats, and staged rollout changes', () => {
  const full = planPromotion(tracksWith([completedAlpha]), completedAlpha, ['42'], {
    rolloutPercent: 100,
  });
  assert.equal(full.action, 'promoted');
  assert.equal(full.release.status, 'completed');

  const already = planPromotion(
    tracksWith([completedAlpha], [{ versionCodes: ['42'], status: 'completed' }]),
    completedAlpha,
    ['42'],
    { rolloutPercent: 100 }
  );
  assert.equal(already.action, 'already-complete');

  const staged = planPromotion(
    tracksWith([completedAlpha], [
      {
        name: 'prod-abc123',
        versionCodes: ['42'],
        status: 'inProgress',
        userFraction: 0.1,
      },
    ]),
    completedAlpha,
    ['42'],
    { rolloutPercent: 50 }
  );
  assert.equal(staged.action, 'rollout-updated');
  assert.equal(staged.release.userFraction, 0.5);

  const completeStaged = planPromotion(
    tracksWith([completedAlpha], [
      {
        name: 'prod-abc123',
        versionCodes: ['42'],
        status: 'inProgress',
        userFraction: 0.5,
      },
    ]),
    completedAlpha,
    ['42'],
    { rolloutPercent: 100 }
  );
  assert.equal(completeStaged.release.status, 'completed');
  assert.equal(completeStaged.release.userFraction, undefined);

  assert.throws(
    () =>
      planPromotion(
        tracksWith([completedAlpha], [
          { versionCodes: ['42'], status: 'inProgress', userFraction: 0.5 },
        ]),
        completedAlpha,
        ['42'],
        { rolloutPercent: 25 }
      ),
    /cannot decrease/
  );
  assert.throws(
    () =>
      planPromotion(
        tracksWith([completedAlpha], [
          { versionCodes: ['7'], status: 'inProgress', userFraction: 0.5 },
        ]),
        completedAlpha,
        ['42'],
        { rolloutPercent: 100 }
      ),
    /resolve it before promoting/
  );
});

test('promotes a bundle, commits, and does not delete the committed edit', async () => {
  const { calls, request } = playRequest({
    tracks: tracksWith([completedAlpha]),
    bundles: { bundles: [{ versionCode: 42 }] },
  });
  const result = await promoteToProduction('token', {}, request);
  assert.equal(result.action, 'promoted');
  assert.deepEqual(result.versionCodes, ['42']);
  assert.deepEqual(
    calls.map(({ method, path }) => [method, path]),
    [
      ['POST', ''],
      ['GET', '/edit-1/tracks'],
      ['GET', '/edit-1/bundles'],
      ['PUT', '/edit-1/tracks/production'],
      ['POST', '/edit-1:commit'],
    ]
  );
  const update = calls.find(({ method }) => method === 'PUT');
  assert.deepEqual(update.body, {
    track: 'production',
    releases: [{ name: 'prod-abc123', versionCodes: ['42'], status: 'completed' }],
  });
});

test('updates a staged rollout and deletes uncommitted edits on failure', async () => {
  const staged = playRequest({
    tracks: tracksWith([completedAlpha], [
      { name: 'prod-abc123', versionCodes: ['42'], status: 'inProgress', userFraction: 0.1 },
    ]),
    bundles: { bundles: [{ versionCode: 42 }] },
  });
  const result = await promoteToProduction(
    'token',
    { rolloutPercent: 50, releaseNotes: 'More fixes' },
    staged.request
  );
  assert.equal(result.action, 'rollout-updated');
  assert.equal(result.rolloutPercent, 50);
  const update = staged.calls.find(({ method }) => method === 'PUT');
  assert.deepEqual(update.body.releases[0], {
    name: 'prod-abc123',
    versionCodes: ['42'],
    status: 'inProgress',
    userFraction: 0.5,
    releaseNotes: [{ language: 'en-US', text: 'More fixes' }],
  });

  const missing = playRequest({
    tracks: tracksWith([completedAlpha]),
    bundles: { bundles: [{ versionCode: 7 }] },
  });
  await assert.rejects(
    promoteToProduction('token', {}, missing.request),
    /not uploaded app bundles/
  );
  assert.equal(missing.calls.at(-1).method, 'DELETE');
});

test('does not create an edit change when the version is already in production', async () => {
  const { calls, request } = playRequest({
    tracks: tracksWith([completedAlpha], [{ versionCodes: ['42'], status: 'completed' }]),
    bundles: { bundles: [{ versionCode: 42 }] },
  });
  const result = await promoteToProduction('token', {}, request);
  assert.equal(result.action, 'already-complete');
  assert.equal(
    calls.some(({ method, path }) => method === 'PUT' || (method === 'POST' && path === '/edit-1:commit')),
    false
  );
  assert.equal(calls.at(-1).method, 'DELETE');
});
