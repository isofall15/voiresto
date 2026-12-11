Configuration de l'internationalisation (langues, routage, direction d'écriture).

## Conventions de langue (décidées le 11/12/2026, phase 32)

Les textes sont dans `src/messages/{fr,en,es,pt,ar}.json` (mêmes clés dans les cinq fichiers, contrôlé par `npm run check:translations`). Les conventions ci-dessous sont gardées par `src/i18n/language-conventions.test.ts`.

| Langue | Convention |
| --- | --- |
| Français | Vouvoiement. Apostrophe typographique `’` (jamais `'`), espace insécable avant `: ; ? !` et `»`, guillemets « », points de suspension `…`. |
| Anglais | Orthographe américaine (comme le slogan « Savor ») : `neighborhood`, `canceled`, `kilometers`, `center`. « email » sans trait d'union ; « Internet » avec majuscule. Pas de tournure calquée sur le français (« Message on WhatsApp », pas « Write on WhatsApp »). |
| Espagnol | Vouvoiement (« usted ») partout, comme le français : `elija`, `escriba`, `su`. Décision du propriétaire du 11/12/2026. |
| Portugais | Portugais du Portugal partout (norme de l'Angola, du Mozambique, de la Guinée-Bissau et du Cap-Vert) : `ligação`, `a carregar`, `palavra-passe`, `contacto`, `o seu` (le possessif prend toujours son article), `de si` pour « de vous ». Jamais `você`, `conexão`, `Carregando`. Décision du propriétaire du 11/12/2026. |
| Arabe | Arabe standard. Signe du tanwin écrit partout (`جدًا`, `أولًا`, `يدويًا`). Consignes au singulier (`أضف`, pas `أضيفوا`). « مدير عام » pour superadministrateur. La règle du mot de passe précise « حرف لاتيني (A-Z) » : c'est la règle réelle (`src/lib/validation/password-rules.ts`). |

Pour ajouter une règle (un mot à bannir, une graphie à imposer), compléter les listes du fichier de test : une faute corrigée ne doit pas revenir au prochain ajout de texte.
