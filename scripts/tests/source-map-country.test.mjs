import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const SCRIPTS = fileURLToPath(new URL('../', import.meta.url));
const STATION_ID = 'awb_0123456789abcdef0123';
const RB_ID = '11111111-1111-1111-1111-111111111111';
const OTHER_RB_ID = '22222222-2222-2222-2222-222222222222';
const VERIFIED_URL = 'https://raw.githubusercontent.com/eyalev/verified-radio-streams/main/stations/all.json';

const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
const writeJson = (path, value) => writeFile(path, JSON.stringify(value, null, 2) + '\n');

function rb(sourceId, countrycode, votes, name = 'Radio Browser record') {
  return {
    stationuuid: sourceId,
    countrycode,
    votes,
    clickcount: 0,
    name,
    url_resolved: `https://audio.example/${sourceId}.mp3`,
    homepage: 'https://radio.example/',
    languagecodes: 'en',
    tags: 'electronic',
  };
}

function verified(countryCode, id, votes = 0) {
  return {
    countryCode,
    id,
    votes,
    name: 'Verified record with a different name',
    stream: `https://audio.example/${id}.mp3`,
    url: 'https://radio.example/',
    langCodes: ['en'],
    genre: ['electronic'],
  };
}

function previousMapping(source, sourceId, country) {
  return { source, sourceId, stationId: STATION_ID, country };
}

async function workspace(t, previous = []) {
  const root = await mkdtemp(join(tmpdir(), 'airwavedb-country-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'scripts'));
  await mkdir(join(root, 'data'));
  await copyFile(join(SCRIPTS, 'sync.mjs'), join(root, 'scripts/sync.mjs'));
  await copyFile(join(SCRIPTS, 'validate.mjs'), join(root, 'scripts/validate.mjs'));
  await writeJson(join(root, 'data/source_map.json'), previous);
  return root;
}

async function generate(root, radioBrowser, verifiedStreams) {
  // Execute the production entry point with both upstream services replaced.
  // Unexpected requests fail locally; this test never falls back to the network.
  const mock = `
    const rb = ${JSON.stringify(radioBrowser)};
    const verified = ${JSON.stringify(verifiedStreams)};
    globalThis.fetch = async (input) => {
      const url = new URL(String(input));
      if (url.href === ${JSON.stringify(VERIFIED_URL)}) {
        return new Response(JSON.stringify(verified));
      }
      if (url.hostname.endsWith('.api.radio-browser.info') &&
          url.pathname === '/json/stations/search' && url.searchParams.get('offset') === '0') {
        return new Response(JSON.stringify(rb));
      }
      throw new Error('Unexpected offline fixture request: ' + url.href);
    };
  `;
  const moduleUrl = `data:text/javascript;base64,${Buffer.from(mock).toString('base64')}`;
  await execFileAsync(process.execPath, ['--import', moduleUrl, join(root, 'scripts/sync.mjs')], {
    env: { ...process.env, ALLOW_SHRINK: '1' },
    timeout: 15_000,
  });
  return {
    mappings: await json(join(root, 'data/source_map.json')),
    countries: await json(join(root, 'data/countries.json')),
    index: await json(join(root, 'data/index.json')),
  };
}

function validate(root) {
  return execFileAsync(process.execPath, [join(root, 'scripts/validate.mjs')], { timeout: 15_000 });
}

test('stable-ID clustering gives DE/HU sources the canonical ZZ country without changing source IDs', async (t) => {
  const previous = [
    previousMapping('radio-browser', RB_ID, 'HU'),
    previousMapping('radio-browser', OTHER_RB_ID, 'DE'),
    previousMapping('verified-radio-streams', 'HU:dance-wave', 'HU'),
  ];
  const root = await workspace(t, previous);
  const out = await generate(root, [rb(RB_ID, '', 100), rb(OTHER_RB_ID, 'DE', 10, 'OPUS record')], [verified('HU', 'dance-wave')]);
  const stations = await json(join(root, 'data/stations/ZZ.json'));

  assert.equal(stations.length, 1);
  assert.equal(stations[0].id, STATION_ID);
  assert.equal(stations[0].country, 'ZZ');
  assert.equal(stations[0].sourceCount, 3);
  assert.deepEqual(out.mappings, previous.map((row) => ({ ...row, country: 'ZZ' })));
  assert.deepEqual(out.countries, [{ code: 'ZZ', stationCount: 1 }]);
  assert.deepEqual(await readdir(join(root, 'data/stations')), ['ZZ.json']);
  assert.equal(out.index.quality.unknownCountry, 1);
  await validate(root);
});

test('known countries also use the canonical station country after stable-ID clustering', async (t) => {
  const previous = [
    previousMapping('radio-browser', RB_ID, 'FR'),
    previousMapping('verified-radio-streams', 'TR:kurd1-fm', 'TR'),
  ];
  const root = await workspace(t, previous);
  const out = await generate(root, [rb(RB_ID, 'FR', 100)], [verified('TR', 'kurd1-fm')]);

  assert.deepEqual(out.mappings, previous.map((row) => ({ ...row, country: 'FR' })));
  assert.equal((await json(join(root, 'data/stations/FR.json')))[0].id, STATION_ID);
  assert.deepEqual(out.countries, [{ code: 'FR', stationCount: 1 }]);
  await validate(root);
});

test('a later canonical country change preserves station identity and updates every mapping', async (t) => {
  const previous = [
    previousMapping('radio-browser', RB_ID, 'DE'),
    previousMapping('verified-radio-streams', 'HU:dance-wave', 'HU'),
  ];
  const root = await workspace(t, previous);
  const before = await generate(root, [rb(RB_ID, 'DE', 100)], [verified('HU', 'dance-wave')]);
  assert.deepEqual(before.mappings, previous.map((row) => ({ ...row, country: 'DE' })));
  await validate(root);

  const after = await generate(root, [rb(RB_ID, '', 100)], [verified('HU', 'dance-wave')]);
  assert.deepEqual(after.mappings, previous.map((row) => ({ ...row, country: 'ZZ' })));
  assert.deepEqual(await readdir(join(root, 'data/stations')), ['ZZ.json']);
  assert.equal((await json(join(root, 'data/stations/ZZ.json')))[0].id, STATION_ID);
  await validate(root);
});

test('unrelated source records in different countries remain separate stations', async (t) => {
  const root = await workspace(t);
  const out = await generate(root, [rb(RB_ID, 'DE', 100)], [verified('HU', 'different-radio')]);

  assert.equal(out.index.stationCount, 2);
  assert.equal(new Set(out.mappings.map((row) => row.stationId)).size, 2);
  assert.deepEqual(out.mappings.map((row) => row.country), ['DE', 'HU']);
  assert.deepEqual(out.countries, [{ code: 'DE', stationCount: 1 }, { code: 'HU', stationCount: 1 }]);
  await validate(root);
});

test('validation rejects a valid-looking country that disagrees with the mapped station', async (t) => {
  const root = await workspace(t, [
    previousMapping('radio-browser', RB_ID, 'ZZ'),
    previousMapping('verified-radio-streams', 'ZZ:unknown-radio', 'ZZ'),
  ]);
  const out = await generate(root, [rb(RB_ID, '', 100)], [verified('ZZ', 'unknown-radio')]);
  await validate(root);

  // Deliberately corrupt only the isolated test fixture, not repository data.
  out.mappings[0].country = 'DE';
  await writeJson(join(root, 'data/source_map.json'), out.mappings);
  await assert.rejects(validate(root), (error) => {
    assert.equal(error.code, 1);
    assert.match(error.stderr, /source_map\.json\[0\]: country DE != station awb_0123456789abcdef0123 country ZZ/);
    return true;
  });
});
