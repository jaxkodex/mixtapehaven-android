import { appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const MAX_PLAY_VERSION_CODE = 2_100_000_000;
const PACKAGE_NAME = 'pe.net.libre.mixtapehaven';
const ALPHA_TRACK = 'alpha';
const PRODUCTION_TRACK = 'production';

function normalizeVersionCodes(codes, context) {
  if (!Array.isArray(codes) || codes.length === 0) {
    throw new Error(`${context} has no version codes`);
  }
  const normalized = codes.map((value) => {
    const code = Number(value);
    if (!Number.isSafeInteger(code) || code < 1 || code > MAX_PLAY_VERSION_CODE) {
      throw new Error(`${context} returned an invalid version code: ${value}`);
    }
    return String(code);
  });
  return [...new Set(normalized)];
}

function sameVersionCodes(left, right) {
  return left.length === right.length && left.every((code) => right.includes(code));
}

function trackReleases(tracks, trackName) {
  return (tracks.tracks ?? []).find((track) => track.track === trackName)?.releases ?? [];
}

function matchingRelease(releases, versionCodes, context) {
  const match = releases.find((release) => {
    const codes = (release.versionCodes ?? []).map(String);
    return codes.some((code) => versionCodes.includes(code));
  });
  if (!match) return null;
  const matchCodes = normalizeVersionCodes(match.versionCodes, context);
  if (!sameVersionCodes(matchCodes, versionCodes)) {
    throw new Error(
      `${context} contains version code(s) ${matchCodes.join(', ')} in the same release as ` +
        `${versionCodes.join(', ')}; refusing to change an unexpected release`
    );
  }
  return match;
}

export function selectAlphaRelease(tracks, requestedVersionCode) {
  const releases = trackReleases(tracks, ALPHA_TRACK).filter(
    (release) => release.status === 'completed'
  );
  if (releases.length === 0) {
    throw new Error('The Google Play alpha track has no completed release to promote');
  }

  const candidates = releases.map((release) => ({
    release,
    versionCodes: normalizeVersionCodes(
      release.versionCodes,
      `Alpha release ${release.name ?? '(unnamed)'}`
    ),
  }));

  if (requestedVersionCode != null) {
    const requested = String(requestedVersionCode);
    const match = candidates.find(({ versionCodes }) => versionCodes.includes(requested));
    if (!match) {
      const available = candidates.flatMap(({ versionCodes }) => versionCodes).sort();
      throw new Error(
        `Version code ${requested} is not on the completed Google Play alpha track` +
          (available.length ? ` (available: ${available.join(', ')})` : '')
      );
    }
    return match.release;
  }

  candidates.sort((left, right) => {
    const leftMax = Math.max(...left.versionCodes.map(Number));
    const rightMax = Math.max(...right.versionCodes.map(Number));
    return rightMax - leftMax;
  });
  return candidates[0].release;
}

export function productionReleaseName(alphaRelease, versionCodes) {
  // Play caps release names at 50 characters. `production-` plus a 40-character
  // commit SHA would be 51, so use `prod-` and keep the full SHA.
  if (typeof alphaRelease.name === 'string' && alphaRelease.name.startsWith('alpha-')) {
    return `prod-${alphaRelease.name.slice('alpha-'.length)}`;
  }
  return `prod-${versionCodes[0]}`;
}

export function buildProductionRelease(alphaRelease, versionCodes, { rolloutPercent, releaseNotes }) {
  const release = {
    name: productionReleaseName(alphaRelease, versionCodes),
    versionCodes,
    status: rolloutPercent === 100 ? 'completed' : 'inProgress',
  };
  if (rolloutPercent < 100) {
    release.userFraction = rolloutPercent / 100;
  }
  if (releaseNotes) {
    release.releaseNotes = [{ language: 'en-US', text: releaseNotes }];
  }
  return release;
}

export function planPromotion(tracks, alphaRelease, versionCodes, { rolloutPercent, releaseNotes }) {
  const productionReleases = trackReleases(tracks, PRODUCTION_TRACK);
  const existing = matchingRelease(
    productionReleases,
    versionCodes,
    'The Google Play production track'
  );

  if (existing) {
    if (existing.status === 'completed') {
      if (rolloutPercent === 100) {
        return { action: 'already-complete', release: existing, status: 'completed', rolloutPercent: 100 };
      }
      throw new Error(
        `Version code(s) ${versionCodes.join(', ')} are already fully released to production; ` +
          'the rollout cannot be decreased'
      );
    }
    if (existing.status === 'inProgress') {
      const currentFraction = Number(existing.userFraction);
      if (!Number.isFinite(currentFraction) || currentFraction <= 0 || currentFraction > 1) {
        throw new Error(
          `The production release for version code(s) ${versionCodes.join(', ')} has an invalid ` +
            `rollout fraction: ${existing.userFraction}`
        );
      }
      const currentPercent = currentFraction * 100;
      const targetFraction = rolloutPercent / 100;
      if (Math.abs(targetFraction - currentFraction) < 1e-9) {
        return {
          action: 'already-at-rollout',
          release: existing,
          status: 'inProgress',
          rolloutPercent,
        };
      }
      if (targetFraction < currentFraction) {
        throw new Error(
          `Version code(s) ${versionCodes.join(', ')} are already rolling out to ` +
            `${currentPercent.toFixed(2).replace(/\.?0+$/, '')}% of production; ` +
            `cannot decrease the rollout to ${rolloutPercent}%`
        );
      }
      const updated = { ...existing };
      if (rolloutPercent === 100) {
        updated.status = 'completed';
        delete updated.userFraction;
      } else {
        updated.status = 'inProgress';
        updated.userFraction = targetFraction;
      }
      if (releaseNotes) {
        updated.releaseNotes = [{ language: 'en-US', text: releaseNotes }];
      }
      return {
        action: 'rollout-updated',
        release: updated,
        status: updated.status,
        rolloutPercent,
      };
    }
    throw new Error(
      `The production release for version code(s) ${versionCodes.join(', ')} is ` +
        `'${existing.status ?? 'unknown'}'; resolve it in Play Console before promoting`
    );
  }

  const blocking = productionReleases.find((release) =>
    ['inProgress', 'halted', 'draft'].includes(release.status)
  );
  if (blocking) {
    throw new Error(
      `The Google Play production track has a '${blocking.status}' release for version code(s) ` +
        `${(blocking.versionCodes ?? []).join(', ')}; resolve it before promoting another version`
    );
  }

  return {
    action: 'promoted',
    release: buildProductionRelease(alphaRelease, versionCodes, { rolloutPercent, releaseNotes }),
    status: rolloutPercent === 100 ? 'completed' : 'inProgress',
    rolloutPercent,
  };
}

export function assertVersionCodesAreBundles(bundlesResponse, versionCodes) {
  const bundleCodes = new Set(
    (bundlesResponse.bundles ?? []).map((bundle) => String(Number(bundle.versionCode)))
  );
  const missing = versionCodes.filter((code) => !bundleCodes.has(code));
  if (missing.length > 0) {
    throw new Error(
      `Version code(s) ${missing.join(', ')} are not uploaded app bundles and cannot be promoted`
    );
  }
}

function parseVersionCode(value) {
  const trimmed = String(value ?? '').trim();
  if (trimmed === '') return null;
  if (!/^\d+$/.test(trimmed)) {
    throw new Error('version_code must be a positive integer');
  }
  const code = Number(trimmed);
  if (!Number.isSafeInteger(code) || code < 1 || code > MAX_PLAY_VERSION_CODE) {
    throw new Error(`version_code must be between 1 and ${MAX_PLAY_VERSION_CODE}`);
  }
  return code;
}

function parseRolloutPercent(value) {
  const trimmed = String(value ?? '100').trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error('rollout_percent must be an integer between 1 and 100');
  }
  const percent = Number(trimmed);
  if (!Number.isSafeInteger(percent) || percent < 1 || percent > 100) {
    throw new Error('rollout_percent must be an integer between 1 and 100');
  }
  return percent;
}

export async function promoteToProduction(
  token,
  { versionCode = null, rolloutPercent = 100, releaseNotes = null } = {},
  request = fetch
) {
  const base = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE_NAME}/edits`;
  async function call(url, method = 'GET', body) {
    const response = await request(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) {
      throw new Error(
        `Google Play API ${method} ${url} failed (${response.status}): ${await response.text()}`
      );
    }
    return response.status === 204 ? {} : response.json();
  }

  const edit = await call(base, 'POST', {});
  if (!edit.id) throw new Error('Google Play did not return an edit ID');
  const editUrl = `${base}/${encodeURIComponent(edit.id)}`;
  let committed = false;

  try {
    const tracks = await call(`${editUrl}/tracks`);
    const alpha = selectAlphaRelease(tracks, versionCode);
    const versionCodes = normalizeVersionCodes(
      alpha.versionCodes,
      `Alpha release ${alpha.name ?? '(unnamed)'}`
    );

    const bundles = await call(`${editUrl}/bundles`);
    assertVersionCodesAreBundles(bundles, versionCodes);

    const plan = planPromotion(tracks, alpha, versionCodes, {
      rolloutPercent,
      releaseNotes,
    });

    if (plan.action === 'promoted' || plan.action === 'rollout-updated') {
      await call(`${editUrl}/tracks/${PRODUCTION_TRACK}`, 'PUT', {
        track: PRODUCTION_TRACK,
        releases: [plan.release],
      });
      await call(`${editUrl}:commit`, 'POST', {});
      committed = true;
    }

    return {
      action: plan.action,
      versionCodes,
      releaseName: plan.release.name ?? '',
      status: plan.status,
      rolloutPercent: plan.rolloutPercent,
    };
  } finally {
    if (!committed) {
      try {
        await call(editUrl, 'DELETE');
      } catch {
        // Keep the original failure rather than masking it with cleanup failure.
      }
    }
  }
}

async function main() {
  if (!process.env.PLAY_ACCESS_TOKEN) {
    throw new Error('PLAY_ACCESS_TOKEN is required');
  }
  const versionCode = parseVersionCode(process.env.PROMOTE_VERSION_CODE);
  const rolloutPercent = parseRolloutPercent(process.env.PROMOTE_ROLLOUT_PERCENT);
  const releaseNotes = String(process.env.PROMOTE_RELEASE_NOTES ?? '').trim() || null;

  const result = await promoteToProduction(process.env.PLAY_ACCESS_TOKEN, {
    versionCode,
    rolloutPercent,
    releaseNotes,
  });

  const outputs = {
    action: result.action,
    version_codes: result.versionCodes.join(','),
    release_name: result.releaseName,
    rollout_percent: String(result.rolloutPercent),
    status: result.status,
  };
  if (process.env.GITHUB_OUTPUT) {
    await appendFile(
      process.env.GITHUB_OUTPUT,
      Object.entries(outputs)
        .map(([key, value]) => `${key}=${value}\n`)
        .join('')
    );
  }
  console.log(
    `${result.action}: version code(s) ${result.versionCodes.join(', ')} ` +
      `(${result.status}, ${result.rolloutPercent}% rollout)`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
