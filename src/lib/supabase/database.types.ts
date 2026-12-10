// Fichier GÉNÉRÉ par « npm run db:types » (CLI Supabase, base locale) : ne pas modifier à la main.
// Régénérer après chaque migration. « node scripts/db-types.mjs --check » vérifie qu'il est à jour.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "administrative_regions": {
                  Row: {
                    "centroid": unknown,"code": string | null,"country_id": string,"created_at": string,"data_version": string,"id": string,"is_active": boolean,"level_id": string,"name": string,"parent_id": string | null,"source": string,"translations": NonNullable<Json>,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "centroid"?: unknown,"code"?: string | null,"country_id": string,"created_at"?: string,"data_version": string,"id"?: string,"is_active"?: boolean,"level_id": string,"name": string,"parent_id"?: string | null,"source": string,"translations"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Update: {
                    "centroid"?: unknown,"code"?: string | null,"country_id"?: string,"created_at"?: string,"data_version"?: string,"id"?: string,"is_active"?: boolean,"level_id"?: string,"name"?: string,"parent_id"?: string | null,"source"?: string,"translations"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "administrative_regions_country_id_fkey"
      columns: ["country_id"]
isOneToOne: false
      referencedRelation: "countries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "administrative_regions_level_fkey"
      columns: ["country_id","level_id"]
isOneToOne: false
      referencedRelation: "country_admin_levels"
      referencedColumns: ["country_id","id"]
    },{
      foreignKeyName: "administrative_regions_parent_fkey"
      columns: ["country_id","parent_id"]
isOneToOne: false
      referencedRelation: "administrative_regions"
      referencedColumns: ["country_id","id"]
    }
                  ]
                },"advertisements": {
                  Row: {
                    "advertiser_name": string,"country_id": string | null,"created_at": string,"created_by": string | null,"ends_at": string,"id": string,"image_path": string | null,"locale": string | null,"placement_code": string,"starts_at": string,"status": Database["public"]['Enums']["advertisement_status"],"target_url": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "advertiser_name": string,"country_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"ends_at": string,"id"?: string,"image_path"?: string | null,"locale"?: string | null,"placement_code": string,"starts_at": string,"status"?: Database["public"]['Enums']["advertisement_status"],"target_url": string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "advertiser_name"?: string,"country_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"ends_at"?: string,"id"?: string,"image_path"?: string | null,"locale"?: string | null,"placement_code"?: string,"starts_at"?: string,"status"?: Database["public"]['Enums']["advertisement_status"],"target_url"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "advertisements_country_id_fkey"
      columns: ["country_id"]
isOneToOne: false
      referencedRelation: "countries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "advertisements_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_logs": {
                  Row: {
                    "action": string,"actor_id": string | null,"actor_role": Database["public"]['Enums']["app_role"] | null,"after_state": Json | null,"before_state": Json | null,"id": string,"ip_hash": string | null,"occurred_at": string,"outcome": Database["public"]['Enums']["audit_outcome"],"request_id": string | null,"resource_id": string | null,"resource_type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"actor_role"?: Database["public"]['Enums']["app_role"] | null,"after_state"?: Json | null,"before_state"?: Json | null,"id"?: string,"ip_hash"?: string | null,"occurred_at"?: string,"outcome"?: Database["public"]['Enums']["audit_outcome"],"request_id"?: string | null,"resource_id"?: string | null,"resource_type": string
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"actor_role"?: Database["public"]['Enums']["app_role"] | null,"after_state"?: Json | null,"before_state"?: Json | null,"id"?: string,"ip_hash"?: string | null,"occurred_at"?: string,"outcome"?: Database["public"]['Enums']["audit_outcome"],"request_id"?: string | null,"resource_id"?: string | null,"resource_type"?: string
                  }
                  Relationships: [
                    
                  ]
                },"countries": {
                  Row: {
                    "bbox_east": number | null,"bbox_north": number | null,"bbox_south": number | null,"bbox_west": number | null,"created_at": string,"currency_code": string,"default_locale": string,"default_timezone": string,"dial_code": string,"economic_zone": Database["public"]['Enums']["economic_zone"],"id": string,"is_active": boolean,"iso2": string,"iso3": string,"names": NonNullable<Json>,"phone_policy": Database["public"]['Enums']["phone_policy"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bbox_east"?: number | null,"bbox_north"?: number | null,"bbox_south"?: number | null,"bbox_west"?: number | null,"created_at"?: string,"currency_code": string,"default_locale": string,"default_timezone": string,"dial_code": string,"economic_zone"?: Database["public"]['Enums']["economic_zone"],"id"?: string,"is_active"?: boolean,"iso2": string,"iso3": string,"names": NonNullable<Json>,"phone_policy"?: Database["public"]['Enums']["phone_policy"],"updated_at"?: string
                  }
                  Update: {
                    "bbox_east"?: number | null,"bbox_north"?: number | null,"bbox_south"?: number | null,"bbox_west"?: number | null,"created_at"?: string,"currency_code"?: string,"default_locale"?: string,"default_timezone"?: string,"dial_code"?: string,"economic_zone"?: Database["public"]['Enums']["economic_zone"],"id"?: string,"is_active"?: boolean,"iso2"?: string,"iso3"?: string,"names"?: NonNullable<Json>,"phone_policy"?: Database["public"]['Enums']["phone_policy"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "countries_currency_code_fkey"
      columns: ["currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    }
                  ]
                },"country_admin_levels": {
                  Row: {
                    "code": string,"country_id": string,"created_at": string,"depth": number,"hierarchy_level": Database["public"]['Enums']["hierarchy_level"] | null,"id": string,"is_required": boolean,"labels": NonNullable<Json>,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"country_id": string,"created_at"?: string,"depth": number,"hierarchy_level"?: Database["public"]['Enums']["hierarchy_level"] | null,"id"?: string,"is_required"?: boolean,"labels": NonNullable<Json>,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"country_id"?: string,"created_at"?: string,"depth"?: number,"hierarchy_level"?: Database["public"]['Enums']["hierarchy_level"] | null,"id"?: string,"is_required"?: boolean,"labels"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "country_admin_levels_country_id_fkey"
      columns: ["country_id"]
isOneToOne: false
      referencedRelation: "countries"
      referencedColumns: ["id"]
    }
                  ]
                },"country_payment_methods": {
                  Row: {
                    "country_id": string,"created_at": string,"is_active": boolean,"method": Database["public"]['Enums']["payment_method"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "country_id": string,"created_at"?: string,"is_active"?: boolean,"method": Database["public"]['Enums']["payment_method"],"updated_at"?: string
                  }
                  Update: {
                    "country_id"?: string,"created_at"?: string,"is_active"?: boolean,"method"?: Database["public"]['Enums']["payment_method"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "country_payment_methods_country_id_fkey"
      columns: ["country_id"]
isOneToOne: false
      referencedRelation: "countries"
      referencedColumns: ["id"]
    }
                  ]
                },"currencies": {
                  Row: {
                    "code": string,"created_at": string,"decimals": number,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"decimals": number,"name": string,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"decimals"?: number,"name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"menu_categories": {
                  Row: {
                    "blocked_at": string | null,"created_at": string,"end_time": string | null,"id": string,"is_active": boolean,"kind": Database["public"]['Enums']["meal_service"],"restaurant_id": string,"start_time": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "blocked_at"?: string | null,"created_at"?: string,"end_time"?: string | null,"id"?: string,"is_active"?: boolean,"kind": Database["public"]['Enums']["meal_service"],"restaurant_id": string,"start_time"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "blocked_at"?: string | null,"created_at"?: string,"end_time"?: string | null,"id"?: string,"is_active"?: boolean,"kind"?: Database["public"]['Enums']["meal_service"],"restaurant_id"?: string,"start_time"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "menu_categories_restaurant_id_fkey"
      columns: ["restaurant_id"]
isOneToOne: false
      referencedRelation: "restaurants"
      referencedColumns: ["id"]
    }
                  ]
                },"menu_translations": {
                  Row: {
                    "created_at": string,"description": string | null,"locale": string,"menu_id": string,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string | null,"locale": string,"menu_id": string,"name": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"description"?: string | null,"locale"?: string,"menu_id"?: string,"name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "menu_translations_menu_id_fkey"
      columns: ["menu_id"]
isOneToOne: false
      referencedRelation: "restaurant_menus"
      referencedColumns: ["id"]
    }
                  ]
                },"notifications": {
                  Row: {
                    "channel": Database["public"]['Enums']["notification_channel"],"created_at": string,"dedupe_key": string | null,"delivery_attempts": number,"delivery_error": string | null,"id": string,"locale": string | null,"next_attempt_at": string | null,"payload": NonNullable<Json>,"read_at": string | null,"restaurant_id": string | null,"sent_at": string | null,"type": Database["public"]['Enums']["notification_type"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel"?: Database["public"]['Enums']["notification_channel"],"created_at"?: string,"dedupe_key"?: string | null,"delivery_attempts"?: number,"delivery_error"?: string | null,"id"?: string,"locale"?: string | null,"next_attempt_at"?: string | null,"payload"?: NonNullable<Json>,"read_at"?: string | null,"restaurant_id"?: string | null,"sent_at"?: string | null,"type": Database["public"]['Enums']["notification_type"],"user_id": string
                  }
                  Update: {
                    "channel"?: Database["public"]['Enums']["notification_channel"],"created_at"?: string,"dedupe_key"?: string | null,"delivery_attempts"?: number,"delivery_error"?: string | null,"id"?: string,"locale"?: string | null,"next_attempt_at"?: string | null,"payload"?: NonNullable<Json>,"read_at"?: string | null,"restaurant_id"?: string | null,"sent_at"?: string | null,"type"?: Database["public"]['Enums']["notification_type"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_restaurant_id_fkey"
      columns: ["restaurant_id"]
isOneToOne: false
      referencedRelation: "restaurants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"payment_transactions": {
                  Row: {
                    "amount_minor": number,"created_at": string,"currency_code": string,"id": string,"occurred_at": string,"payload": NonNullable<Json>,"payment_id": string,"provider_code": string,"provider_transaction_ref": string | null,"status": Database["public"]['Enums']["transaction_status"],"type": Database["public"]['Enums']["transaction_type"],"webhook_event_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_minor": number,"created_at"?: string,"currency_code": string,"id"?: string,"occurred_at"?: string,"payload"?: NonNullable<Json>,"payment_id": string,"provider_code": string,"provider_transaction_ref"?: string | null,"status": Database["public"]['Enums']["transaction_status"],"type": Database["public"]['Enums']["transaction_type"],"webhook_event_id"?: string | null
                  }
                  Update: {
                    "amount_minor"?: number,"created_at"?: string,"currency_code"?: string,"id"?: string,"occurred_at"?: string,"payload"?: NonNullable<Json>,"payment_id"?: string,"provider_code"?: string,"provider_transaction_ref"?: string | null,"status"?: Database["public"]['Enums']["transaction_status"],"type"?: Database["public"]['Enums']["transaction_type"],"webhook_event_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_transactions_currency_code_fkey"
      columns: ["currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "payment_transactions_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: false
      referencedRelation: "payments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payment_transactions_webhook_event_id_fkey"
      columns: ["webhook_event_id"]
isOneToOne: false
      referencedRelation: "webhook_events"
      referencedColumns: ["id"]
    }
                  ]
                },"payments": {
                  Row: {
                    "amount_minor": number,"confirmed_at": string | null,"covers_from": string | null,"covers_to": string | null,"created_at": string,"currency_code": string,"failed_at": string | null,"failure_code": string | null,"id": string,"initiated_at": string,"internal_reference": string,"method": Database["public"]['Enums']["payment_method"] | null,"pricing_plan_id": string | null,"provider_code": string,"provider_reference": string | null,"purpose": Database["public"]['Enums']["payment_purpose"],"restaurant_id": string,"status": Database["public"]['Enums']["payment_status"],"subscription_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_minor": number,"confirmed_at"?: string | null,"covers_from"?: string | null,"covers_to"?: string | null,"created_at"?: string,"currency_code": string,"failed_at"?: string | null,"failure_code"?: string | null,"id"?: string,"initiated_at"?: string,"internal_reference"?: string,"method"?: Database["public"]['Enums']["payment_method"] | null,"pricing_plan_id"?: string | null,"provider_code": string,"provider_reference"?: string | null,"purpose"?: Database["public"]['Enums']["payment_purpose"],"restaurant_id": string,"status"?: Database["public"]['Enums']["payment_status"],"subscription_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "amount_minor"?: number,"confirmed_at"?: string | null,"covers_from"?: string | null,"covers_to"?: string | null,"created_at"?: string,"currency_code"?: string,"failed_at"?: string | null,"failure_code"?: string | null,"id"?: string,"initiated_at"?: string,"internal_reference"?: string,"method"?: Database["public"]['Enums']["payment_method"] | null,"pricing_plan_id"?: string | null,"provider_code"?: string,"provider_reference"?: string | null,"purpose"?: Database["public"]['Enums']["payment_purpose"],"restaurant_id"?: string,"status"?: Database["public"]['Enums']["payment_status"],"subscription_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payments_currency_code_fkey"
      columns: ["currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "payments_pricing_plan_id_fkey"
      columns: ["pricing_plan_id"]
isOneToOne: false
      referencedRelation: "pricing_plans"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_restaurant_id_fkey"
      columns: ["restaurant_id"]
isOneToOne: false
      referencedRelation: "restaurants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_subscription_fkey"
      columns: ["subscription_id","restaurant_id"]
isOneToOne: false
      referencedRelation: "subscriptions"
      referencedColumns: ["id","restaurant_id"]
    }
                  ]
                },"permissions": {
                  Row: {
                    "code": string,"created_at": string,"description": string,"is_reserved": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"description": string,"is_reserved"?: boolean
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"description"?: string,"is_reserved"?: boolean
                  }
                  Relationships: [
                    
                  ]
                },"platform_settings": {
                  Row: {
                    "created_at": string,"description": string | null,"is_sensitive": boolean,"key": string,"updated_at": string,"updated_by": string | null,"value": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string | null,"is_sensitive"?: boolean,"key": string,"updated_at"?: string,"updated_by"?: string | null,"value": NonNullable<Json>
                  }
                  Update: {
                    "created_at"?: string,"description"?: string | null,"is_sensitive"?: boolean,"key"?: string,"updated_at"?: string,"updated_by"?: string | null,"value"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "platform_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"pricing_plans": {
                  Row: {
                    "amount_minor": number,"created_at": string,"currency_code": string,"effective_from": string,"effective_to": string | null,"id": string,"is_active": boolean,"period_months": number,"plan_code": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_minor": number,"created_at"?: string,"currency_code": string,"effective_from": string,"effective_to"?: string | null,"id"?: string,"is_active"?: boolean,"period_months"?: number,"plan_code"?: string,"updated_at"?: string
                  }
                  Update: {
                    "amount_minor"?: number,"created_at"?: string,"currency_code"?: string,"effective_from"?: string,"effective_to"?: string | null,"id"?: string,"is_active"?: boolean,"period_months"?: number,"plan_code"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "pricing_plans_currency_code_fkey"
      columns: ["currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"email": string,"full_name": string,"id": string,"is_active": boolean,"phone": string | null,"preferred_locale": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email": string,"full_name": string,"id": string,"is_active"?: boolean,"phone"?: string | null,"preferred_locale"?: string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string,"full_name"?: string,"id"?: string,"is_active"?: boolean,"phone"?: string | null,"preferred_locale"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"refunds": {
                  Row: {
                    "amount_minor": number,"created_at": string,"currency_code": string,"id": string,"payment_id": string,"provider_refund_reference": string | null,"reason": string | null,"requested_by": string | null,"status": Database["public"]['Enums']["transaction_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_minor": number,"created_at"?: string,"currency_code": string,"id"?: string,"payment_id": string,"provider_refund_reference"?: string | null,"reason"?: string | null,"requested_by"?: string | null,"status"?: Database["public"]['Enums']["transaction_status"],"updated_at"?: string
                  }
                  Update: {
                    "amount_minor"?: number,"created_at"?: string,"currency_code"?: string,"id"?: string,"payment_id"?: string,"provider_refund_reference"?: string | null,"reason"?: string | null,"requested_by"?: string | null,"status"?: Database["public"]['Enums']["transaction_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "refunds_currency_code_fkey"
      columns: ["currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "refunds_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: false
      referencedRelation: "payments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "refunds_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"restaurant_drafts": {
                  Row: {
                    "created_at": string,"data": NonNullable<Json>,"owner_id": string,"step": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"data"?: NonNullable<Json>,"owner_id": string,"step"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"data"?: NonNullable<Json>,"owner_id"?: string,"step"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "restaurant_drafts_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"restaurant_menus": {
                  Row: {
                    "blocked_at": string | null,"category_id": string,"created_at": string,"description": string | null,"id": string,"is_active": boolean,"name": string,"photo_path": string | null,"position": number,"restaurant_id": string,"thumbnail_path": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "blocked_at"?: string | null,"category_id": string,"created_at"?: string,"description"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"photo_path"?: string | null,"position"?: number,"restaurant_id": string,"thumbnail_path"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "blocked_at"?: string | null,"category_id"?: string,"created_at"?: string,"description"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"photo_path"?: string | null,"position"?: number,"restaurant_id"?: string,"thumbnail_path"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "restaurant_menus_category_fkey"
      columns: ["category_id","restaurant_id"]
isOneToOne: false
      referencedRelation: "menu_categories"
      referencedColumns: ["id","restaurant_id"]
    },{
      foreignKeyName: "restaurant_menus_restaurant_id_fkey"
      columns: ["restaurant_id"]
isOneToOne: false
      referencedRelation: "restaurants"
      referencedColumns: ["id"]
    }
                  ]
                },"restaurant_photos": {
                  Row: {
                    "alt_text": string,"byte_size": number,"content_type": string,"created_at": string,"height": number,"hidden_at": string | null,"id": string,"is_primary": boolean,"position": number,"restaurant_id": string,"reviewed_at": string | null,"storage_path": string,"thumbnail_path": string | null,"width": number
                  }
                  ComputedFields: never
                  Insert: {
                    "alt_text": string,"byte_size": number,"content_type": string,"created_at"?: string,"height": number,"hidden_at"?: string | null,"id"?: string,"is_primary"?: boolean,"position"?: number,"restaurant_id": string,"reviewed_at"?: string | null,"storage_path": string,"thumbnail_path"?: string | null,"width": number
                  }
                  Update: {
                    "alt_text"?: string,"byte_size"?: number,"content_type"?: string,"created_at"?: string,"height"?: number,"hidden_at"?: string | null,"id"?: string,"is_primary"?: boolean,"position"?: number,"restaurant_id"?: string,"reviewed_at"?: string | null,"storage_path"?: string,"thumbnail_path"?: string | null,"width"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "restaurant_photos_restaurant_id_fkey"
      columns: ["restaurant_id"]
isOneToOne: false
      referencedRelation: "restaurants"
      referencedColumns: ["id"]
    }
                  ]
                },"restaurant_translations": {
                  Row: {
                    "created_at": string,"description": string,"locale": string,"restaurant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description": string,"locale": string,"restaurant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"description"?: string,"locale"?: string,"restaurant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "restaurant_translations_restaurant_id_fkey"
      columns: ["restaurant_id"]
isOneToOne: false
      referencedRelation: "restaurants"
      referencedColumns: ["id"]
    }
                  ]
                },"restaurants": {
                  Row: {
                    "archived_at": string | null,"arrondissement_id": string | null,"commune_id": string | null,"country_id": string,"created_at": string,"deactivated_by_admin_at": string | null,"department_id": string | null,"description": string | null,"description_hidden_at": string | null,"description_reviewed_at": string | null,"id": string,"is_publicly_visible": boolean,"latitude": number,"locality_id": string | null,"location": unknown,"longitude": number,"manual_locality": string | null,"manual_locality_flagged_at": string | null,"manual_locality_reviewed_at": string | null,"name": string,"neighborhood": string,"owner_id": string,"phone_country_code": string,"phone_number": string,"primary_locale": string,"published_at": string | null,"region_id": string | null,"reviewed_at": string | null,"slug": string,"status": Database["public"]['Enums']["restaurant_status"],"timezone": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"arrondissement_id"?: string | null,"commune_id"?: string | null,"country_id": string,"created_at"?: string,"deactivated_by_admin_at"?: string | null,"department_id"?: string | null,"description"?: string | null,"description_hidden_at"?: string | null,"description_reviewed_at"?: string | null,"id"?: string,"is_publicly_visible"?: boolean,"latitude": number,"locality_id"?: string | null,"location"?: never,"longitude": number,"manual_locality"?: string | null,"manual_locality_flagged_at"?: string | null,"manual_locality_reviewed_at"?: string | null,"name": string,"neighborhood": string,"owner_id": string,"phone_country_code": string,"phone_number": string,"primary_locale"?: string,"published_at"?: string | null,"region_id"?: string | null,"reviewed_at"?: string | null,"slug": string,"status"?: Database["public"]['Enums']["restaurant_status"],"timezone": string,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"arrondissement_id"?: string | null,"commune_id"?: string | null,"country_id"?: string,"created_at"?: string,"deactivated_by_admin_at"?: string | null,"department_id"?: string | null,"description"?: string | null,"description_hidden_at"?: string | null,"description_reviewed_at"?: string | null,"id"?: string,"is_publicly_visible"?: boolean,"latitude"?: number,"locality_id"?: string | null,"location"?: never,"longitude"?: number,"manual_locality"?: string | null,"manual_locality_flagged_at"?: string | null,"manual_locality_reviewed_at"?: string | null,"name"?: string,"neighborhood"?: string,"owner_id"?: string,"phone_country_code"?: string,"phone_number"?: string,"primary_locale"?: string,"published_at"?: string | null,"region_id"?: string | null,"reviewed_at"?: string | null,"slug"?: string,"status"?: Database["public"]['Enums']["restaurant_status"],"timezone"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "restaurants_arrondissement_id_fkey"
      columns: ["arrondissement_id"]
isOneToOne: false
      referencedRelation: "administrative_regions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "restaurants_commune_id_fkey"
      columns: ["commune_id"]
isOneToOne: false
      referencedRelation: "administrative_regions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "restaurants_country_id_fkey"
      columns: ["country_id"]
isOneToOne: false
      referencedRelation: "countries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "restaurants_department_id_fkey"
      columns: ["department_id"]
isOneToOne: false
      referencedRelation: "administrative_regions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "restaurants_locality_id_fkey"
      columns: ["locality_id"]
isOneToOne: false
      referencedRelation: "administrative_regions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "restaurants_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "restaurants_region_id_fkey"
      columns: ["region_id"]
isOneToOne: false
      referencedRelation: "administrative_regions"
      referencedColumns: ["id"]
    }
                  ]
                },"role_permissions": {
                  Row: {
                    "permission_code": string,"role": Database["public"]['Enums']["app_role"]
                  }
                  ComputedFields: never
                  Insert: {
                    "permission_code": string,"role": Database["public"]['Enums']["app_role"]
                  }
                  Update: {
                    "permission_code"?: string,"role"?: Database["public"]['Enums']["app_role"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "role_permissions_permission_code_fkey"
      columns: ["permission_code"]
isOneToOne: false
      referencedRelation: "permissions"
      referencedColumns: ["code"]
    }
                  ]
                },"scheduled_job_runs": {
                  Row: {
                    "details": NonNullable<Json>,"error_count": number,"finished_at": string | null,"id": string,"job_name": string,"processed_count": number,"request_id": string | null,"started_at": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "details"?: NonNullable<Json>,"error_count"?: number,"finished_at"?: string | null,"id"?: string,"job_name": string,"processed_count"?: number,"request_id"?: string | null,"started_at"?: string,"status"?: string
                  }
                  Update: {
                    "details"?: NonNullable<Json>,"error_count"?: number,"finished_at"?: string | null,"id"?: string,"job_name"?: string,"processed_count"?: number,"request_id"?: string | null,"started_at"?: string,"status"?: string
                  }
                  Relationships: [
                    
                  ]
                },"sponsored_restaurants": {
                  Row: {
                    "created_at": string,"ends_at": string,"id": string,"offered_at": string | null,"offered_by": string | null,"payment_id": string | null,"priority": number,"restaurant_id": string,"starts_at": string,"status": Database["public"]['Enums']["sponsorship_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"ends_at": string,"id"?: string,"offered_at"?: string | null,"offered_by"?: string | null,"payment_id"?: string | null,"priority"?: number,"restaurant_id": string,"starts_at": string,"status"?: Database["public"]['Enums']["sponsorship_status"],"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"ends_at"?: string,"id"?: string,"offered_at"?: string | null,"offered_by"?: string | null,"payment_id"?: string | null,"priority"?: number,"restaurant_id"?: string,"starts_at"?: string,"status"?: Database["public"]['Enums']["sponsorship_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sponsored_restaurants_offered_by_fkey"
      columns: ["offered_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sponsored_restaurants_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: false
      referencedRelation: "payments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sponsored_restaurants_restaurant_id_fkey"
      columns: ["restaurant_id"]
isOneToOne: false
      referencedRelation: "restaurants"
      referencedColumns: ["id"]
    }
                  ]
                },"subscriptions": {
                  Row: {
                    "amount_minor": number | null,"created_at": string,"currency_code": string | null,"expires_at": string | null,"id": string,"last_payment_at": string | null,"payment_status": Database["public"]['Enums']["payment_status"] | null,"pricing_plan_id": string | null,"restaurant_id": string,"started_at": string | null,"status": Database["public"]['Enums']["subscription_status"],"transaction_reference": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_minor"?: number | null,"created_at"?: string,"currency_code"?: string | null,"expires_at"?: string | null,"id"?: string,"last_payment_at"?: string | null,"payment_status"?: Database["public"]['Enums']["payment_status"] | null,"pricing_plan_id"?: string | null,"restaurant_id": string,"started_at"?: string | null,"status"?: Database["public"]['Enums']["subscription_status"],"transaction_reference"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "amount_minor"?: number | null,"created_at"?: string,"currency_code"?: string | null,"expires_at"?: string | null,"id"?: string,"last_payment_at"?: string | null,"payment_status"?: Database["public"]['Enums']["payment_status"] | null,"pricing_plan_id"?: string | null,"restaurant_id"?: string,"started_at"?: string | null,"status"?: Database["public"]['Enums']["subscription_status"],"transaction_reference"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "subscriptions_currency_code_fkey"
      columns: ["currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "subscriptions_pricing_plan_id_fkey"
      columns: ["pricing_plan_id"]
isOneToOne: false
      referencedRelation: "pricing_plans"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subscriptions_restaurant_id_fkey"
      columns: ["restaurant_id"]
isOneToOne: true
      referencedRelation: "restaurants"
      referencedColumns: ["id"]
    }
                  ]
                },"user_permissions": {
                  Row: {
                    "granted_at": string,"granted_by": string | null,"permission_code": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "granted_at"?: string,"granted_by"?: string | null,"permission_code": string,"user_id": string
                  }
                  Update: {
                    "granted_at"?: string,"granted_by"?: string | null,"permission_code"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_permissions_granted_by_fkey"
      columns: ["granted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_permissions_permission_code_fkey"
      columns: ["permission_code"]
isOneToOne: false
      referencedRelation: "permissions"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "user_permissions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"user_roles": {
                  Row: {
                    "granted_at": string,"granted_by": string | null,"role": Database["public"]['Enums']["app_role"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "granted_at"?: string,"granted_by"?: string | null,"role": Database["public"]['Enums']["app_role"],"user_id": string
                  }
                  Update: {
                    "granted_at"?: string,"granted_by"?: string | null,"role"?: Database["public"]['Enums']["app_role"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_roles_granted_by_fkey"
      columns: ["granted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_roles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"webhook_events": {
                  Row: {
                    "attempts": number,"created_at": string,"id": string,"last_error": string | null,"payload": NonNullable<Json>,"processed_at": string | null,"processing_status": Database["public"]['Enums']["webhook_processing_status"],"provider_code": string,"provider_event_id": string,"received_at": string,"signature_verified": boolean,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"created_at"?: string,"id"?: string,"last_error"?: string | null,"payload"?: NonNullable<Json>,"processed_at"?: string | null,"processing_status"?: Database["public"]['Enums']["webhook_processing_status"],"provider_code": string,"provider_event_id": string,"received_at"?: string,"signature_verified"?: boolean,"updated_at"?: string
                  }
                  Update: {
                    "attempts"?: number,"created_at"?: string,"id"?: string,"last_error"?: string | null,"payload"?: NonNullable<Json>,"processed_at"?: string | null,"processing_status"?: Database["public"]['Enums']["webhook_processing_status"],"provider_code"?: string,"provider_event_id"?: string,"received_at"?: string,"signature_verified"?: boolean,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            "public_menu_categories": {
                  Row: {
                    "end_time": string | null,"id": string,"kind": Database["public"]['Enums']["meal_service"],"restaurant_id": string,"start_time": string | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"public_restaurant_menus": {
                  Row: {
                    "category_id": string,"description": string | null,"id": string,"name": string,"photo_path": string | null,"position": number,"restaurant_id": string,"thumbnail_path": string | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"public_restaurant_photos": {
                  Row: {
                    "alt_text": string,"height": number,"id": string,"is_primary": boolean,"position": number,"restaurant_id": string,"storage_path": string,"thumbnail_path": string | null,"width": number
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"public_restaurants": {
                  Row: {
                    "arrondissement_id": string | null,"commune_id": string | null,"country_id": string,"department_id": string | null,"description": string | null,"id": string,"latitude": number,"locality_id": string | null,"longitude": number,"manual_locality": string | null,"name": string,"neighborhood": string,"phone_country_code": string,"phone_number": string,"primary_locale": string,"region_id": string | null,"slug": string,"timezone": string
                  }
                  ComputedFields: never
                  Insert: {
                           "arrondissement_id"?: string | null,"commune_id"?: string | null,"country_id"?: string | null,"department_id"?: string | null,"description"?: never,"id"?: string | null,"latitude"?: number | null,"locality_id"?: string | null,"longitude"?: number | null,"manual_locality"?: string | null,"name"?: string | null,"neighborhood"?: string | null,"phone_country_code"?: string | null,"phone_number"?: string | null,"primary_locale"?: string | null,"region_id"?: string | null,"slug"?: string | null,"timezone"?: string | null
                         }
                        Update: {
                           "arrondissement_id"?: string | null,"commune_id"?: string | null,"country_id"?: string | null,"department_id"?: string | null,"description"?: never,"id"?: string | null,"latitude"?: number | null,"locality_id"?: string | null,"longitude"?: number | null,"manual_locality"?: string | null,"name"?: string | null,"neighborhood"?: string | null,"phone_country_code"?: string | null,"phone_number"?: string | null,"primary_locale"?: string | null,"region_id"?: string | null,"slug"?: string | null,"timezone"?: string | null
                         }
                        Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "admin_attach_locality":
{ Args: { "p_reason": string,"p_restaurant_id": string,"p_unit_id": string }; Returns: Json
                           },
"admin_begin_refund":
{ Args: { "p_payment_id": string,"p_reason": string }; Returns: Json
                           },
"admin_create_price_version":
{ Args: { "p_amount_minor": number,"p_currency_code": string,"p_effective_from"?: string,"p_plan_code": string }; Returns: Json
                           },
"admin_end_sponsorship":
{ Args: { "p_reason": string,"p_sponsorship_id": string }; Returns: Json
                           },
"admin_find_sponsorship_candidates":
{ Args: { "p_limit"?: number,"p_query": string }; Returns: {
              "id": string,"name": string,"slug": string
            }[]
                           },
"admin_grant_sponsorship":
{ Args: { "p_reason": string,"p_restaurant_id": string }; Returns: Json
                           },
"admin_list_sponsorships":
{ Args: { "p_limit"?: number,"p_offset"?: number }; Returns: {
              "ends_at": string,"id": string,"offered": boolean,"restaurant_id": string,"restaurant_name": string,"restaurant_slug": string,"starts_at": string,"status": Database["public"]['Enums']["sponsorship_status"],"total_count": number
            }[]
                           },
"admin_log_export":
{ Args: { "p_filters": Json,"p_list": string,"p_rows": number }; Returns: undefined
                           },
"admin_manage_subscription":
{ Args: { "p_action": string,"p_days"?: number,"p_reason": string,"p_subscription_id": string }; Returns: Json
                           },
"admin_owner_restaurant_slugs":
{ Args: { "p_user_id": string }; Returns: string[]
                           },
"admin_record_refund_reference":
{ Args: { "p_provider_reference": string,"p_refund_id": string }; Returns: Json
                           },
"admin_review_item":
{ Args: { "p_decision": string,"p_id": string,"p_kind": string,"p_reason"?: string }; Returns: Json
                           },
"admin_set_content_block":
{ Args: { "p_blocked": boolean,"p_id": string,"p_kind": string,"p_reason": string }; Returns: Json
                           },
"admin_set_restaurant_status":
{ Args: { "p_action": string,"p_reason": string,"p_restaurant_id": string }; Returns: Json
                           },
"admin_statistics":
{ Args: { "p_from": string,"p_to": string }; Returns: Json
                           },
"begin_sponsorship_payment":
{ Args: { "p_method": Database["public"]['Enums']["payment_method"],"p_pending_ttl_minutes"?: number,"p_pricing_plan_id": string,"p_provider_code": string,"p_request_id"?: string,"p_restaurant_id": string }; Returns: Json
                           },
"begin_subscription_payment":
{ Args: { "p_method": Database["public"]['Enums']["payment_method"],"p_pending_ttl_minutes"?: number,"p_pricing_plan_id": string,"p_provider_code": string,"p_request_id"?: string,"p_restaurant_id": string }; Returns: Json
                           },
"claim_pending_emails":
{ Args: { "p_batch_size"?: number,"p_lease_minutes"?: number,"p_max_attempts"?: number }; Returns: Json
                           },
"enqueue_expiry_reminders":
{ Args: { "p_limit"?: number }; Returns: Json
                           },
"expire_due_sponsorships":
{ Args: { "p_limit"?: number,"p_request_id"?: string }; Returns: Json
                           },
"expire_due_subscriptions":
{ Args: { "p_batch_size"?: number,"p_exclude"?: (string)[],"p_request_id"?: string }; Returns: Json
                           },
"finish_scheduled_job_run":
{ Args: { "p_details"?: Json,"p_errors": number,"p_processed": number,"p_run_id": string,"p_status": string }; Returns: undefined
                           },
"mark_email_delivery":
{ Args: { "p_error_code"?: string,"p_id": string,"p_sent": boolean }; Returns: undefined
                           },
"platform_public_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"process_payment_webhook":
{ Args: { "p_amount_minor"?: number,"p_currency_code"?: string,"p_event_id": string,"p_event_type": string,"p_failure_code"?: string,"p_internal_reference": string,"p_payload": Json,"p_provider_code": string,"p_provider_reference"?: string,"p_request_id"?: string }; Returns: Json
                           },
"public_sitemap_restaurants":
{ Args: { "p_limit": number,"p_offset": number }; Returns: {
              "last_modified": string,"slug": string,"total": number
            }[]
                           },
"register_restaurant_photo":
{ Args: { "p_actor": string,"p_alt_text": string,"p_byte_size": number,"p_content_type": string,"p_height": number,"p_restaurant_id": string,"p_storage_object_id": string,"p_storage_path": string,"p_thumbnail_object_id": string,"p_thumbnail_path": string,"p_width": number }; Returns: string
                           },
"search_nearby_restaurants":
{ Args: { "p_after_distance"?: number,"p_after_id"?: string,"p_latitude": number,"p_limit"?: number,"p_longitude": number }; Returns: {
              "distance_m": number,"id": string,"name": string,"phone_country_code": string,"phone_number": string,"slug": string,"thumbnail_path": string
            }[]
                           },
"search_nearby_with_sponsored":
{ Args: { "p_after_distance"?: number,"p_after_id"?: string,"p_latitude": number,"p_limit"?: number,"p_longitude": number }; Returns: {
              "distance_m": number,"id": string,"name": string,"phone_country_code": string,"phone_number": string,"slug": string,"sponsored": boolean,"thumbnail_path": string
            }[]
                           },
"search_restaurants":
{ Args: { "p_after_distance"?: number,"p_after_id"?: string,"p_after_name"?: string,"p_area_id"?: string,"p_country_id"?: string,"p_latitude"?: number,"p_limit"?: number,"p_longitude"?: number,"p_neighborhood"?: string,"p_query"?: string }; Returns: {
              "distance_m": number,"id": string,"name": string,"phone_country_code": string,"phone_number": string,"slug": string,"thumbnail_path": string
            }[]
                           },
"set_menu_photo":
{ Args: { "p_actor": string,"p_menu_id": string,"p_photo_object_id"?: string,"p_photo_path"?: string,"p_restaurant_id": string,"p_thumbnail_object_id"?: string,"p_thumbnail_path"?: string }; Returns: undefined
                           },
"start_scheduled_job_run":
{ Args: { "p_job_name": string,"p_request_id"?: string }; Returns: string
                           }
          }
          Enums: {
            "advertisement_status": "draft"|"active"|"paused"|"ended","app_role": "visitor"|"restaurateur"|"admin"|"superadmin","audit_outcome": "success"|"denied"|"error","economic_zone": "uemoa"|"cemac"|"other","hierarchy_level": "region"|"department"|"arrondissement"|"commune"|"locality","meal_service": "breakfast"|"lunch"|"snack"|"dinner","notification_channel": "in_app"|"email","notification_type": "subscription_expiring"|"subscription_expired"|"payment_succeeded"|"payment_failed"|"restaurant_suspended"|"restaurant_reactivated","payment_method": "wave"|"orange_money"|"mtn_momo"|"other_mobile_money"|"card","payment_purpose": "subscription"|"sponsorship","payment_status": "pending"|"succeeded"|"failed"|"canceled"|"refunded"|"partially_refunded","phone_policy": "required"|"optional","restaurant_status": "draft"|"pending_payment"|"active"|"inactive"|"suspended"|"archived","sponsorship_status": "pending"|"active"|"ended"|"canceled","subscription_status": "pending"|"active"|"expired"|"suspended"|"canceled"|"payment_failed","transaction_status": "pending"|"succeeded"|"failed","transaction_type": "charge"|"refund","webhook_processing_status": "received"|"processing"|"processed"|"failed"|"ignored"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "advertisement_status": ["draft", "active", "paused", "ended"],"app_role": ["visitor", "restaurateur", "admin", "superadmin"],"audit_outcome": ["success", "denied", "error"],"economic_zone": ["uemoa", "cemac", "other"],"hierarchy_level": ["region", "department", "arrondissement", "commune", "locality"],"meal_service": ["breakfast", "lunch", "snack", "dinner"],"notification_channel": ["in_app", "email"],"notification_type": ["subscription_expiring", "subscription_expired", "payment_succeeded", "payment_failed", "restaurant_suspended", "restaurant_reactivated"],"payment_method": ["wave", "orange_money", "mtn_momo", "other_mobile_money", "card"],"payment_purpose": ["subscription", "sponsorship"],"payment_status": ["pending", "succeeded", "failed", "canceled", "refunded", "partially_refunded"],"phone_policy": ["required", "optional"],"restaurant_status": ["draft", "pending_payment", "active", "inactive", "suspended", "archived"],"sponsorship_status": ["pending", "active", "ended", "canceled"],"subscription_status": ["pending", "active", "expired", "suspended", "canceled", "payment_failed"],"transaction_status": ["pending", "succeeded", "failed"],"transaction_type": ["charge", "refund"],"webhook_processing_status": ["received", "processing", "processed", "failed", "ignored"]
          }
        }
} as const
