const test = require('node:test'), assert = require('node:assert');
const http = require('http'), path = require('path');
const exec = require('util').promisify(require('child_process').execFile);

// Fausse borne locale : aucun test ne touche le vrai relais.
test('commandes sur une fausse borne', async t => {
  const recus = [];
  const srv = http.createServer((req, res) => {
    let c = ''; req.on('data', d => c += d);
    req.on('end', () => {
      if (req.headers['x-voltia-key'] !== 'bonne') { res.statusCode = 401; return res.end('{}'); }
      recus.push(JSON.parse(c)); res.end('{"online":true}');
    });
  });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  t.after(() => srv.close());
  const run = (args, cle = 'bonne') => exec('node', [path.join(__dirname, 'voltia.js'), ...args],
    { env: { ...process.env, VOLTIA_KEY: cle, VOLTIA_URL: `http://127.0.0.1:${srv.address().port}` } });

  assert.strictEqual(JSON.parse((await run(['etat', '--json'])).stdout).online, true);
  assert.match((await run(['demarrer'])).stdout, /Rien envoyé/);
  assert.strictEqual(recus.length, 1);
  await run(['intensite', '10', '--confirme']);
  assert.deepStrictEqual(recus[1], { action: 'set_current', amps: 10 });
  await assert.rejects(run(['intensite', '32', '--confirme']), /6 à 16/);
  await assert.rejects(run(['etat'], 'fausse'), /refusée/);
  assert.match((await run(['cout', '10'])).stdout, /2,50 €/);
});
