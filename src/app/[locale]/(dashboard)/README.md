Espace restaurateur (pages privées, rendu dynamique). Le gabarit `layout.tsx` appelle la garde `requireUserOrRedirect` ; chaque page appelle aussi la sienne (un gabarit n’est pas rendu à chaque navigation). Pages : `dashboard` (accueil) et `dashboard/profile` (« Mon profil »).

`dashboard/notifications` (phase 19) : centre de notifications du restaurateur ; la cloche et son compteur sont dans le bandeau du gabarit (`NotificationsBar`, fonctionnalité `notifications`).
