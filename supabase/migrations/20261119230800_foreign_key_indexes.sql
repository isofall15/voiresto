-- Index des deux clés étrangères COMPOSITES de la phase 7 que l'analyseur de performance de Supabase signale
-- (« unindexed_foreign_keys ») : l'index existant ne couvre que la première colonne ou n'est pas ordonné de la
-- même façon. Sans index, la suppression ou la modification de la ligne référencée (abonnement, catégorie de
-- menu) parcourt toute la table référençante ; avec lui, la vérification d'intégrité est un accès par index.

create index payments_subscription_restaurant_idx
  on public.payments (subscription_id, restaurant_id)
  where subscription_id is not null;

create index restaurant_menus_category_restaurant_idx
  on public.restaurant_menus (category_id, restaurant_id);
