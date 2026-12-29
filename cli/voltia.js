#!/usr/bin/env node
// Commandes pour la borne, via le même relais que l'appli. Lecture seule, sauf --confirme.
'use strict';
const fs = require('fs'), path = require('path');
const APP = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const relais = () => process.env.VOLTIA_URL || (APP.match(/const DEF_URL='([^']+)'/) || [])[1];

const AIDE = `Usage : node cli/voltia.js <commande> [--json]
Lecture : etat | planning | historique [jours] | consommation
Action (ajouter --confirme) : demarrer | arreter | intensite <6-16>
Calcul : cout <kwh> [tarif €/kWh, défaut 0.25]
Clé : variable d'environnement VOLTIA_KEY (jamais en argument).`;

async function appel(action, extra = {}) {
  const key = process.env.VOLTIA_KEY;
  if (!key) throw new Error('VOLTIA_KEY manquante');
  const url = relais();
  if (!url) throw new Error('Adresse du relais introuvable');
  let r;
  try {
    r = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { 'content-type': 'application/json', 'x-voltia-key': key },
      body: JSON.stringify({ action, ...extra }) });
  } catch (e) { throw new Error(e.name === 'TimeoutError' ? 'Délai dépassé' : 'Relais injoignable'); }
  const j = await r.json().catch(() => null);
  if (r.status === 401) throw new Error('Clé Voltia refusée');
  if (!r.ok) throw new Error((j && j.error) || 'Erreur ' + r.status);
  return j;
}

async function main() {
  const args = process.argv.slice(2);
  const json = args.includes('--json'), oui = args.includes('--confirme');
  const [cmd, a, b] = args.filter(x => !x.startsWith('--'));
  const sortir = (o, texte) => console.log(json || !texte ? JSON.stringify(o, null, json ? 0 : 2) : texte);
  const action = async (nom, extra, libelle) => {
    if (!oui) return console.log(`Rien envoyé. Pour ${libelle}, relancer avec --confirme.`);
    sortir(await appel(nom, extra));
  };
  switch (cmd) {
    case undefined: case 'aide': return console.log(AIDE);
    case 'etat': return sortir(await appel('status'));
    case 'planning': return sortir(await appel('get_schedule'));
    case 'historique': {
      const jours = a === undefined ? 7 : Number(a);
      if (!Number.isInteger(jours) || jours < 1) throw new Error('Nombre de jours invalide');
      return sortir(await appel('history', { days: jours }));
    }
    case 'consommation': return sortir(await appel('consumption'));
    case 'demarrer': return action('start', {}, 'démarrer la charge');
    case 'arreter': return action('stop', {}, 'arrêter la charge');
    case 'intensite': {
      const amps = Number(a);
      if (!Number.isInteger(amps) || amps < 6 || amps > 16) throw new Error('Intensité : entier de 6 à 16 A');
      return action('set_current', { amps }, `régler ${amps} A`);
    }
    case 'cout': {
      const kwh = Number(a), tarif = b === undefined ? 0.25 : Number(b);
      if (!(kwh >= 0) || !(tarif >= 0)) throw new Error('Usage : cout <kwh> [tarif]');
      return sortir({ kwh, tarif, euros: Math.round(kwh * tarif * 100) / 100 },
        `${kwh} kWh : ${(kwh * tarif).toFixed(2).replace('.', ',')} €`);
    }
    default: throw new Error('Commande inconnue : ' + cmd + '\n' + AIDE);
  }
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
