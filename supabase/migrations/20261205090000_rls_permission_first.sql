-- Performance (prompt 26) : dans les politiques de lecture, la permission est examinée AVANT la propriété.
--
-- « private.is_restaurant_owner(...) » reçoit une colonne : elle est donc appelée une fois PAR LIGNE examinée.
-- « (select private.has_permission(...)) » ne dépend d'aucune colonne : elle est évaluée une seule fois par requête. Écrite en
-- premier, elle dispense l'administration de l'appel par ligne (PostgreSQL évalue un « ou » dans l'ordre écrit et s'arrête au
-- premier vrai). Mesuré sur 200 000 paiements : le comptage de l'administration passait par 200 000 appels (4,5 secondes).
--
-- Le résultat des politiques est STRICTEMENT le même (« a ou b » = « b ou a ») : aucune ligne de plus, aucune de moins. Seul
-- l'ordre d'évaluation change. Les droits des restaurateurs et des visiteurs sont inchangés.

alter policy menu_categories_select_own_or_admin on public.menu_categories
  using (
    (select private.has_any_permission(array['menus:read_all', 'menus:moderate']))
    or private.is_restaurant_owner(restaurant_id)
  );

alter policy payment_transactions_select_own_or_admin on public.payment_transactions
  using (
    (select private.has_permission('payments:read_all'))
    or private.is_payment_owner(payment_id)
  );

alter policy payments_select_own_or_admin on public.payments
  using (
    (select private.has_permission('payments:read_all'))
    or private.is_restaurant_owner(restaurant_id)
  );

alter policy refunds_select_own_or_admin on public.refunds
  using (
    (select private.has_permission('payments:read_all'))
    or private.is_payment_owner(payment_id)
  );

alter policy restaurant_menus_select_own_or_admin on public.restaurant_menus
  using (
    (select private.has_any_permission(array['menus:read_all', 'menus:moderate']))
    or private.is_restaurant_owner(restaurant_id)
  );

alter policy restaurant_photos_select_own_or_admin on public.restaurant_photos
  using (
    (select private.has_any_permission(array['restaurants:read_all', 'restaurants:moderate']))
    or private.is_restaurant_owner(restaurant_id)
  );

alter policy sponsored_restaurants_select_own_or_admin on public.sponsored_restaurants
  using (
    (select private.has_permission('ads:manage'))
    or private.is_restaurant_owner(restaurant_id)
  );

alter policy subscriptions_select_own_or_admin on public.subscriptions
  using (
    (select private.has_any_permission(array['subscriptions:read_all', 'subscriptions:manage']))
    or private.is_restaurant_owner(restaurant_id)
  );

alter policy restaurant_translations_select_own_or_admin on public.restaurant_translations
  using (
    (select private.has_any_permission(array['restaurants:read_all', 'restaurants:moderate']))
    or private.is_restaurant_owner(restaurant_id)
  );

alter policy menu_translations_select_own_or_admin on public.menu_translations
  using (
    exists (
      select 1
      from public.restaurant_menus as m
      where m.id = menu_translations.menu_id
        and (
          (select private.has_any_permission(array['menus:read_all', 'menus:moderate']))
          or private.is_restaurant_owner(m.restaurant_id)
        )
    )
  );
