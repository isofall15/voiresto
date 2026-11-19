-- Catalogue initial des permissions et permissions détenues d'office par le superadministrateur.
--
-- But : alimenter la table permissions avec le catalogue de docs/roles-permissions.md, section 4, qui prévoit
-- une alimentation « par migration » : ces valeurs sont indispensables au fonctionnement des politiques
-- (prompt 08) dans tous les environnements, contrairement aux jeux de données de supabase/seed/.
-- Les permissions « réservées » ne sont attribuables qu'au superadministrateur (contrainte de la base).
--
-- Convention : toute migration qui ajoute une permission DOIT aussi la donner au superadministrateur dans
-- role_permissions (un test pgTAP vérifie que le superadministrateur les détient toutes).
-- Les rôles « admin », « restaurateur » et « visitor » n'ont aucune permission d'office : l'administrateur les
-- reçoit une à une (user_permissions), le restaurateur agit sur ses propres ressources (propriété vérifiée
-- en base) et le visiteur n'a aucune identité.

insert into public.permissions (code, description, is_reserved) values
  ('users:read', 'Consulter les comptes et leurs profils', false),
  ('users:suspend', 'Suspendre ou réactiver un compte', false),
  ('users:delete', 'Supprimer ou anonymiser un compte', true),
  ('roles:manage', 'Attribuer ou retirer un rôle', true),
  ('permissions:grant', 'Accorder ou retirer des permissions', true),
  ('restaurants:read_all', 'Consulter tous les restaurants, quel que soit leur statut', false),
  ('restaurants:moderate', 'Corriger ou masquer des informations et des photos', false),
  ('restaurants:activate', 'Activer ou réactiver un restaurant', false),
  ('restaurants:suspend', 'Suspendre un restaurant', false),
  ('restaurants:deactivate', 'Désactiver un restaurant', false),
  ('restaurants:delete', 'Supprimer un restaurant (suppression logique)', false),
  ('menus:read_all', 'Consulter tous les menus, quel que soit leur état', false),
  ('menus:moderate', 'Modifier, désactiver ou supprimer des menus', false),
  ('geography:manage', 'Gérer pays, subdivisions, niveaux et suggestions de localités', false),
  ('subscriptions:read_all', 'Consulter tous les abonnements', false),
  ('subscriptions:manage', 'Prolonger, suspendre ou annuler un abonnement manuellement', false),
  ('payments:read_all', 'Consulter tous les paiements et transactions', false),
  ('payments:refund', 'Déclencher un remboursement', true),
  ('pricing:manage', 'Créer et valider des versions de tarifs', true),
  ('ads:manage', 'Gérer les publicités et les restaurants sponsorisés', false),
  ('settings:manage', 'Gérer les langues et les paramètres généraux non sensibles', false),
  ('settings:manage_sensitive', 'Gérer les paramètres de sécurité et de paiement', true),
  ('stats:read', 'Consulter les statistiques globales', false),
  ('audit:read', 'Consulter le journal d''audit', false),
  ('webhooks:read', 'Consulter les charges brutes des webhooks', true);

-- Le superadministrateur détient toutes les permissions d'office.
insert into public.role_permissions (role, permission_code)
select 'superadmin', p.code from public.permissions as p;
