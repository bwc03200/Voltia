// Vérifie que le JavaScript de index.html se lit sans erreur de syntaxe.
const fs = require('fs'), vm = require('vm');
const html = fs.readFileSync('index.html', 'utf8');
const blocs = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
if (!blocs.length) { console.error('Aucun script trouvé'); process.exit(1); }
blocs.forEach(b => new vm.Script(b[1]));
console.log('Syntaxe OK : ' + blocs.length + ' script(s)');
