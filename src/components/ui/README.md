Composants du design system.

`TurnstileChallenge` (phase 12) : défi Cloudflare Turnstile à chargement **différé** (le script n’est ajouté à la page qu’à l’affichage du composant), rendu explicite ; aucun texte (les libellés viennent du parent) ; sa clé est transmise par le serveur au moment du défi. Utilisé par la page « mot de passe oublié ». Une CSP propre à cette page autorise `https://challenges.cloudflare.com` (`src/lib/security/headers.ts`).
