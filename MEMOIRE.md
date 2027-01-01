# Mémoire du projet

Un fait par ligne, avec sa preuve. `node cli/memoire.cjs verif` signale les faits périmés.
Ajouter un fait à chaque décision, bug corrigé ou leçon apprise.

- L'appli peut commander la vraie borne via le relais Supabase, même si le README parle de démonstration [[index.html :: connecté à ta vraie borne]]
- La clé de la borne n'est jamais dans le code : en ligne de commande elle vient de VOLTIA_KEY [[cli/voltia.js :: VOLTIA_KEY]]
- Toute action sur la borne en ligne de commande exige --confirme [[cli/voltia.js :: --confirme]]
- À chaque nouvelle version, changer le nom du cache, sinon les téléphones gardent l'ancienne [[sw.js :: const CACHE = 'borne-v]]
- Chaque envoi sur main publie tout de suite le site [[.github/workflows/pages.yml :: branches: [main]]]
- Voltia ne pilote pas les bornes publiques : suivi estimé (temps × puissance, 7,4 kW max) et rappels envoyés par le relais [[bornes.js :: set_pub_reminders]]
- Les rappels des bornes publiques sont gardés dans voltia_watch.pub_rem et envoyés par le tick chaque minute (relais v31) [[bornes.js :: liveReminders]]
