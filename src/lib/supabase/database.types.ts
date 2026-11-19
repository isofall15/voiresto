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
                },"countries": {
                  Row: {
                    "created_at": string,"currency_code": string,"default_locale": string,"default_timezone": string,"dial_code": string,"economic_zone": Database["public"]['Enums']["economic_zone"],"id": string,"is_active": boolean,"iso2": string,"iso3": string,"names": NonNullable<Json>,"phone_policy": Database["public"]['Enums']["phone_policy"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"currency_code": string,"default_locale": string,"default_timezone": string,"dial_code": string,"economic_zone"?: Database["public"]['Enums']["economic_zone"],"id"?: string,"is_active"?: boolean,"iso2": string,"iso3": string,"names": NonNullable<Json>,"phone_policy"?: Database["public"]['Enums']["phone_policy"],"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"currency_code"?: string,"default_locale"?: string,"default_timezone"?: string,"dial_code"?: string,"economic_zone"?: Database["public"]['Enums']["economic_zone"],"id"?: string,"is_active"?: boolean,"iso2"?: string,"iso3"?: string,"names"?: NonNullable<Json>,"phone_policy"?: Database["public"]['Enums']["phone_policy"],"updated_at"?: string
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
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            [_ in never]: never
          }
          Enums: {
            "app_role": "visitor"|"restaurateur"|"admin"|"superadmin","economic_zone": "uemoa"|"cemac"|"other","hierarchy_level": "region"|"department"|"arrondissement"|"commune"|"locality","payment_method": "wave"|"orange_money"|"mtn_momo"|"other_mobile_money"|"card","phone_policy": "required"|"optional"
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
            "app_role": ["visitor", "restaurateur", "admin", "superadmin"],"economic_zone": ["uemoa", "cemac", "other"],"hierarchy_level": ["region", "department", "arrondissement", "commune", "locality"],"payment_method": ["wave", "orange_money", "mtn_momo", "other_mobile_money", "card"],"phone_policy": ["required", "optional"]
          }
        }
} as const
