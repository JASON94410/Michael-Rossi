# Site de Michael Rossi : règles pour les assistants IA

Site statique (HTML, CSS, JavaScript), sans étape de construction. Tout ce qui arrive sur `main` est publié sur https://www.michaelrossi.fr.

- Ne travaille jamais sur `main` : crée une branche, puis une pull request avec un seul sujet. Quand les tests sont au vert et que Michael est d'accord, fusionne-la : aucune validation de Jay n'est nécessaire.
- Lance les tests avant chaque commit. S'ils échouent, corrige le site, pas le test. Si un test ne correspond plus à un changement voulu, explique-le dans la pull request.
- Première fois : `cd .github/tests && npm ci && npx playwright install chromium`
- Ensuite : `npm test --prefix .github/tests`
- N'envoie jamais de vrai message par le formulaire pendant un essai.
- N'invente ni avis, ni chiffre, ni promesse de résultat ou de guérison.
- Une nouvelle page a un titre, une description et un seul `h1`, et son adresse est ajoutée à `sitemap.xml`.
