export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      // Períodos de responsabilidade por agenda (`de` incluso, `ate` exclusivo).
      // Escrita só pelo gatilho `agenda_registrar_responsavel` (via agenda_transferir).
      agenda_responsaveis: {
        Row: { id: string; tenant_id: string; agenda_id: string; user_id: string; de: string; ate: string | null; created_by: string | null; created_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      agendas: {
        Row: { id: string; tenant_id: string; unit_id: string | null; name: string; description: string | null; owner_id: string; responsible_id: string; can_responsible_edit: boolean; active: boolean; imprevistos: boolean; periodos_inativa: Json; created_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; unit_id?: string | null; name: string; description?: string | null; owner_id: string; responsible_id: string; can_responsible_edit?: boolean; active?: boolean; imprevistos?: boolean; periodos_inativa?: Json; created_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; unit_id?: string | null; name?: string; description?: string | null; owner_id?: string; responsible_id?: string; can_responsible_edit?: boolean; active?: boolean; imprevistos?: boolean; periodos_inativa?: Json; created_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      agenda_tasks: {
        Row: { id: string; tenant_id: string; agenda_id: string; title: string; description: string | null; scheduled_time: string | null; duration_minutes: number; frequency: Database["public"]["Enums"]["agenda_frequency"]; weekdays: number[]; day_of_month: number | null; fixed_date: string | null; sort: number; active: boolean; flexible: boolean; vigente_de: string; vigente_ate: string | null; created_at: string }
        Insert: { id?: string; tenant_id: string; agenda_id: string; title: string; description?: string | null; scheduled_time?: string | null; duration_minutes?: number; frequency?: Database["public"]["Enums"]["agenda_frequency"]; weekdays?: number[]; day_of_month?: number | null; fixed_date?: string | null; sort?: number; active?: boolean; flexible?: boolean; vigente_de?: string; vigente_ate?: string | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; agenda_id?: string; title?: string; description?: string | null; scheduled_time?: string | null; duration_minutes?: number; frequency?: Database["public"]["Enums"]["agenda_frequency"]; weekdays?: number[]; day_of_month?: number | null; fixed_date?: string | null; sort?: number; active?: boolean; flexible?: boolean; vigente_de?: string; vigente_ate?: string | null; created_at?: string }
        Relationships: []
      }
      agenda_logs: {
        Row: { id: string; tenant_id: string; agenda_id: string; task_id: string; log_date: string; status: Database["public"]["Enums"]["agenda_log_status"]; note: string | null; actual_minutes: number | null; done_by: string | null; done_at: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; agenda_id: string; task_id: string; log_date: string; status?: Database["public"]["Enums"]["agenda_log_status"]; note?: string | null; actual_minutes?: number | null; done_by?: string | null; done_at?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; agenda_id?: string; task_id?: string; log_date?: string; status?: Database["public"]["Enums"]["agenda_log_status"]; note?: string | null; actual_minutes?: number | null; done_by?: string | null; done_at?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      agenda_log_comments: {
        Row: { id: string; tenant_id: string; log_id: string; author_id: string; body: string; created_at: string }
        Insert: { id?: string; tenant_id: string; log_id: string; author_id: string; body: string; created_at?: string }
        Update: { id?: string; tenant_id?: string; log_id?: string; author_id?: string; body?: string; created_at?: string }
        Relationships: []
      }
      agenda_log_attachments: {
        Row: { id: string; tenant_id: string; log_id: string; path: string; filename: string; size: number | null; content_type: string | null; uploaded_by: string; created_at: string }
        Insert: { id?: string; tenant_id: string; log_id: string; path: string; filename: string; size?: number | null; content_type?: string | null; uploaded_by: string; created_at?: string }
        Update: { id?: string; tenant_id?: string; log_id?: string; path?: string; filename?: string; size?: number | null; content_type?: string | null; uploaded_by?: string; created_at?: string }
        Relationships: []
      }
      action_items: {
        Row: {
          assignee_id: string | null
          completed_at: string | null
          created_at: string
          created_by: string | null
          description: string | null
          due_date: string | null
          id: string
          meeting_id: string | null
          occurrence_id: string | null
          priority: Database["public"]["Enums"]["priority_level"]
          status: Database["public"]["Enums"]["action_status"]
          tenant_id: string
          title: string
          updated_at: string
        }
        Insert: {
          assignee_id?: string | null
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          meeting_id?: string | null
          occurrence_id?: string | null
          priority?: Database["public"]["Enums"]["priority_level"]
          status?: Database["public"]["Enums"]["action_status"]
          tenant_id: string
          title: string
          updated_at?: string
        }
        Update: {
          assignee_id?: string | null
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          meeting_id?: string | null
          occurrence_id?: string | null
          priority?: Database["public"]["Enums"]["priority_level"]
          status?: Database["public"]["Enums"]["action_status"]
          tenant_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "action_items_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "action_items_meeting_id_fkey"
            columns: ["meeting_id"]
            isOneToOne: false
            referencedRelation: "meetings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "action_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          changes: Json | null
          created_at: string
          entity_id: string | null
          entity_label: string | null
          entity_type: string
          id: number
          summary: string | null
          tenant_id: string | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          changes?: Json | null
          created_at?: string
          entity_id?: string | null
          entity_label?: string | null
          entity_type: string
          id?: never
          summary?: string | null
          tenant_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          changes?: Json | null
          created_at?: string
          entity_id?: string | null
          entity_label?: string | null
          entity_type?: string
          id?: never
          summary?: string | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      goal_updates: {
        Row: {
          created_at: string
          created_by: string | null
          goal_id: string
          id: string
          note: string | null
          value: number
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          goal_id: string
          id?: string
          note?: string | null
          value: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          goal_id?: string
          id?: string
          note?: string | null
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "goal_updates_goal_id_fkey"
            columns: ["goal_id"]
            isOneToOne: false
            referencedRelation: "goals"
            referencedColumns: ["id"]
          },
        ]
      }
      goals: {
        Row: {
          created_at: string
          created_by: string | null
          current_value: number
          description: string | null
          id: string
          owner_id: string | null
          period_end: string | null
          period_start: string | null
          status: Database["public"]["Enums"]["goal_status"]
          target_value: number
          tenant_id: string
          title: string
          unit: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          current_value?: number
          description?: string | null
          id?: string
          owner_id?: string | null
          period_end?: string | null
          period_start?: string | null
          status?: Database["public"]["Enums"]["goal_status"]
          target_value?: number
          tenant_id: string
          title: string
          unit?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          current_value?: number
          description?: string | null
          id?: string
          owner_id?: string | null
          period_end?: string | null
          period_start?: string | null
          status?: Database["public"]["Enums"]["goal_status"]
          target_value?: number
          tenant_id?: string
          title?: string
          unit?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "goals_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goals_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      meeting_participants: {
        Row: {
          created_at: string
          meeting_id: string
          response: Database["public"]["Enums"]["participant_response"]
          user_id: string
        }
        Insert: {
          created_at?: string
          meeting_id: string
          response?: Database["public"]["Enums"]["participant_response"]
          user_id: string
        }
        Update: {
          created_at?: string
          meeting_id?: string
          response?: Database["public"]["Enums"]["participant_response"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "meeting_participants_meeting_id_fkey"
            columns: ["meeting_id"]
            isOneToOne: false
            referencedRelation: "meetings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meeting_participants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      meetings: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          ends_at: string
          ics_sequence: number
          id: string
          organizer_id: string | null
          room_id: string | null
          room_ids: string[]
          salas_faltando: string[]
          series_id: string | null
          series_slot: string | null
          series_detached: boolean
          starts_at: string
          status: Database["public"]["Enums"]["meeting_status"]
          tenant_id: string
          title: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          ends_at: string
          ics_sequence?: number
          id?: string
          organizer_id?: string | null
          room_id?: string | null
          room_ids?: string[]
          salas_faltando?: string[]
          series_id?: string | null
          series_slot?: string | null
          series_detached?: boolean
          starts_at: string
          status?: Database["public"]["Enums"]["meeting_status"]
          tenant_id: string
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          ends_at?: string
          ics_sequence?: number
          id?: string
          organizer_id?: string | null
          room_id?: string | null
          room_ids?: string[]
          salas_faltando?: string[]
          series_id?: string | null
          series_slot?: string | null
          series_detached?: boolean
          starts_at?: string
          status?: Database["public"]["Enums"]["meeting_status"]
          tenant_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "meetings_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meetings_organizer_id_fkey"
            columns: ["organizer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meetings_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meetings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      memberships: {
        Row: {
          admission_date: string | null
          created_at: string
          department_id: string | null
          dismissed_at: string | null
          employee_code: string | null
          id: string
          is_active: boolean
          /** Departamento Pessoal (era "RH"): atribuição, não perfil. Só owner/admin concedem. */
          is_hr: boolean
          /** Área de Gente: lê o pessoal da empresa inteira, sem agir. Só owner/admin concedem. */
          is_gente: boolean
          is_ticket_manager: boolean
          is_training_manager: boolean
          is_avaliador_blitz: boolean
          is_ajusta_equipe: boolean
          /** "Vê os ausentes do momento" (07/12/2026): a aba Ausentes agora. Só owner/admin concedem. */
          is_ve_ausentes: boolean
          /** "Envia comunicados" (10/12/2026): gere os comunicados sem ser admin. Só owner/admin concedem. */
          is_envia_comunicados: boolean
          is_redefine_senha: boolean
          fora_da_folha: boolean
          /** Sindicato atual (09/12/2026): decide a regra de início das férias. Só owner/admin/DP definem. */
          sindicato_id: string | null
          manager_id: string | null
          position_id: string | null
          position_level_id: string | null
          hierarchy_level_id: string | null
          role: Database["public"]["Enums"]["member_role"]
          subdepartment_id: string | null
          tenant_id: string
          user_id: string
        }
        Insert: {
          admission_date?: string | null
          created_at?: string
          department_id?: string | null
          dismissed_at?: string | null
          employee_code?: string | null
          id?: string
          is_active?: boolean
          is_hr?: boolean
          is_gente?: boolean
          is_ticket_manager?: boolean
          is_training_manager?: boolean
          is_avaliador_blitz?: boolean
          is_ajusta_equipe?: boolean
          is_ve_ausentes?: boolean
          is_envia_comunicados?: boolean
          is_redefine_senha?: boolean
          fora_da_folha?: boolean
          sindicato_id?: string | null
          manager_id?: string | null
          position_id?: string | null
          position_level_id?: string | null
          hierarchy_level_id?: string | null
          role?: Database["public"]["Enums"]["member_role"]
          subdepartment_id?: string | null
          tenant_id: string
          user_id: string
        }
        Update: {
          admission_date?: string | null
          created_at?: string
          department_id?: string | null
          dismissed_at?: string | null
          employee_code?: string | null
          id?: string
          is_active?: boolean
          is_hr?: boolean
          is_gente?: boolean
          is_ticket_manager?: boolean
          is_training_manager?: boolean
          is_avaliador_blitz?: boolean
          is_ajusta_equipe?: boolean
          is_ve_ausentes?: boolean
          is_envia_comunicados?: boolean
          is_redefine_senha?: boolean
          fora_da_folha?: boolean
          sindicato_id?: string | null
          manager_id?: string | null
          position_id?: string | null
          position_level_id?: string | null
          hierarchy_level_id?: string | null
          role?: Database["public"]["Enums"]["member_role"]
          subdepartment_id?: string | null
          tenant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memberships_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memberships_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memberships_sindicato_id_fkey"
            columns: ["sindicato_id"]
            isOneToOne: false
            referencedRelation: "sindicatos"
            referencedColumns: ["id"]
          },
        ]
      }
      units: {
        Row: { id: string; tenant_id: string; name: string; kind: Database["public"]["Enums"]["unit_kind"]; cnpj: string | null; created_at: string }
        Insert: { id?: string; tenant_id: string; name: string; kind?: Database["public"]["Enums"]["unit_kind"]; cnpj?: string | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; kind?: Database["public"]["Enums"]["unit_kind"]; cnpj?: string | null; created_at?: string }
        Relationships: []
      }
      unit_modules: {
        Row: { tenant_id: string; unit_id: string; module_key: string; state: Database["public"]["Enums"]["unit_module_state"]; updated_at: string; updated_by: string | null }
        Insert: { tenant_id: string; unit_id: string; module_key: string; state?: Database["public"]["Enums"]["unit_module_state"]; updated_at?: string; updated_by?: string | null }
        Update: { tenant_id?: string; unit_id?: string; module_key?: string; state?: Database["public"]["Enums"]["unit_module_state"]; updated_at?: string; updated_by?: string | null }
        Relationships: []
      }
      platform_module_flags: {
        Row: { module_key: string; under_construction: boolean; updated_at: string }
        Insert: { module_key: string; under_construction?: boolean; updated_at?: string }
        Update: { module_key?: string; under_construction?: boolean; updated_at?: string }
        Relationships: []
      }
      platform_settings: {
        Row: { id: boolean; openai_api_key: string | null; resend_api_key: string | null; openai_model: string; openai_transcribe_model: string; openai_vision_model: string; updated_at: string }
        Insert: { id?: boolean; openai_api_key?: string | null; resend_api_key?: string | null; openai_model?: string; openai_transcribe_model?: string; openai_vision_model?: string; updated_at?: string }
        Update: { id?: boolean; openai_api_key?: string | null; resend_api_key?: string | null; openai_model?: string; openai_transcribe_model?: string; updated_at?: string }
        Relationships: []
      }
      module_interest: {
        Row: { id: string; tenant_id: string; unit_id: string; module_key: string; user_id: string; hits: number; created_at: string; last_at: string }
        Insert: { id?: string; tenant_id: string; unit_id: string; module_key: string; user_id: string; hits?: number; created_at?: string; last_at?: string }
        Update: { id?: string; tenant_id?: string; unit_id?: string; module_key?: string; user_id?: string; hits?: number; created_at?: string; last_at?: string }
        Relationships: []
      }
      departments: {
        Row: { id: string; tenant_id: string; name: string; active: boolean; created_at: string }
        Insert: { id?: string; tenant_id: string; name: string; active?: boolean; created_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; active?: boolean; created_at?: string }
        Relationships: []
      }
      subdepartments: {
        Row: { id: string; tenant_id: string; department_id: string; name: string; active: boolean; created_at: string }
        Insert: { id?: string; tenant_id: string; department_id: string; name: string; active?: boolean; created_at?: string }
        Update: { id?: string; tenant_id?: string; department_id?: string; name?: string; active?: boolean; created_at?: string }
        Relationships: []
      }
      positions: {
        Row: { id: string; tenant_id: string; name: string; active: boolean; created_at: string }
        Insert: { id?: string; tenant_id: string; name: string; active?: boolean; created_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; active?: boolean; created_at?: string }
        Relationships: []
      }
      position_levels: {
        Row: { id: string; tenant_id: string; name: string; active: boolean; created_at: string }
        Insert: { id?: string; tenant_id: string; name: string; active?: boolean; created_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; active?: boolean; created_at?: string }
        Relationships: []
      }
      // Hierarquia (Diretoria, Gerência, ...). O `rank` é o que a diferencia dos
      // demais catálogos: hierarquia tem ordem, e sem ele a lista sairia
      // alfabética, com "Analista" acima de "Diretoria".
      hierarchy_levels: {
        Row: { id: string; tenant_id: string; name: string; rank: number; active: boolean; em_reunioes: boolean; created_at: string }
        Insert: { id?: string; tenant_id: string; name: string; rank?: number; active?: boolean; em_reunioes?: boolean; created_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; rank?: number; active?: boolean; em_reunioes?: boolean; created_at?: string }
        Relationships: []
      }
      membership_history: {
        Row: {
          changed_by: string | null
          created_at: string
          department_id: string | null
          dismissed_at: string | null
          effective_from: string
          effective_to: string | null
          employee_code: string | null
          hierarchy_level_id: string | null
          id: string
          is_active: boolean
          manager_id: string | null
          membership_id: string
          position_id: string | null
          position_level_id: string | null
          role: Database["public"]["Enums"]["member_role"]
          source: string
          subdepartment_id: string | null
          tenant_id: string
          unit_ids: string[]
          user_id: string
        }
        // escrita é exclusiva do trigger no banco: o app nunca insere/atualiza
        Insert: never
        Update: never
        Relationships: []
      }
      membership_units: {
        Row: { membership_id: string; unit_id: string }
        Insert: { membership_id: string; unit_id: string }
        Update: { membership_id?: string; unit_id?: string }
        Relationships: []
      }
      // room_ids (01/12/2026): uma sala por unidade; room_id é sempre a primeira.
      // base_date, last_slot, last_held_on e next_time são do banco: a próxima
      // data sai deles (ver 20261201170000_reunioes_salas_por_unidade.sql)
      meeting_series: {
        Row: { id: string; tenant_id: string; name: string; periodicity: Database["public"]["Enums"]["meeting_periodicity"]; next_date: string | null; start_time: string | null; auto_book: boolean; ics_sequence: number; objetivo: string | null; owner: string | null; owner_user_id: string | null; room_id: string | null; room_ids: string[]; base_date: string | null; last_slot: string | null; last_held_on: string | null; next_time: string | null; is_online: boolean; participants_text: string | null; duration_min: number | null; duration_unit: string; content: Json; general_rules: Json; how_to: Json; is_active: boolean; is_private: boolean; no_calendario: boolean; deleted_at: string | null; created_by: string | null; created_at: string }
        Insert: { id?: string; tenant_id: string; name: string; periodicity?: Database["public"]["Enums"]["meeting_periodicity"]; next_date?: string | null; start_time?: string | null; auto_book?: boolean; ics_sequence?: number; objetivo?: string | null; owner?: string | null; owner_user_id?: string | null; room_id?: string | null; room_ids?: string[]; base_date?: string | null; last_slot?: string | null; last_held_on?: string | null; next_time?: string | null; is_online?: boolean; participants_text?: string | null; duration_min?: number | null; duration_unit?: string; content?: Json; general_rules?: Json; how_to?: Json; is_active?: boolean; is_private?: boolean; deleted_at?: string | null; created_by?: string | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; periodicity?: Database["public"]["Enums"]["meeting_periodicity"]; next_date?: string | null; start_time?: string | null; auto_book?: boolean; ics_sequence?: number; objetivo?: string | null; owner?: string | null; owner_user_id?: string | null; room_id?: string | null; room_ids?: string[]; base_date?: string | null; last_slot?: string | null; last_held_on?: string | null; next_time?: string | null; is_online?: boolean; participants_text?: string | null; duration_min?: number | null; duration_unit?: string; content?: Json; general_rules?: Json; how_to?: Json; is_active?: boolean; is_private?: boolean; deleted_at?: string | null; created_by?: string | null; created_at?: string }
        Relationships: []
      }
      meeting_series_participants: {
        Row: { series_id: string; user_id: string; via_nivel: boolean }
        Insert: { series_id: string; user_id: string; via_nivel?: boolean }
        Update: { series_id?: string; user_id?: string; via_nivel?: boolean }
        Relationships: []
      }
      meeting_series_niveis: {
        Row: { series_id: string; hierarchy_level_id: string }
        Insert: { series_id: string; hierarchy_level_id: string }
        Update: { series_id?: string; hierarchy_level_id?: string }
        Relationships: []
      }
      meeting_series_fora: {
        Row: { series_id: string; user_id: string }
        Insert: { series_id: string; user_id: string }
        Update: { series_id?: string; user_id?: string }
        Relationships: []
      }
      meeting_series_units: {
        Row: { series_id: string; unit_id: string }
        Insert: { series_id: string; unit_id: string }
        Update: { series_id?: string; unit_id?: string }
        Relationships: []
      }
      meeting_recordings: {
        Row: { id: string; tenant_id: string; occurrence_id: string; path: string; filename: string; size: number | null; content_type: string | null; duration_seconds: number | null; source: string; transcript: string | null; transcript_status: Database["public"]["Enums"]["recording_transcript_status"]; transcript_error: string | null; transcribed_at: string | null; uploaded_by: string | null; created_at: string }
        Insert: { id?: string; tenant_id: string; occurrence_id: string; path: string; filename: string; size?: number | null; content_type?: string | null; duration_seconds?: number | null; source?: string; transcript?: string | null; transcript_status?: Database["public"]["Enums"]["recording_transcript_status"]; transcript_error?: string | null; transcribed_at?: string | null; uploaded_by?: string | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; occurrence_id?: string; path?: string; filename?: string; size?: number | null; content_type?: string | null; duration_seconds?: number | null; source?: string; transcript?: string | null; transcript_status?: Database["public"]["Enums"]["recording_transcript_status"]; transcript_error?: string | null; transcribed_at?: string | null; uploaded_by?: string | null; created_at?: string }
        Relationships: []
      }
      holidays: {
        // tipo (27/11/2026): "feriado" conta no art. 134 das férias; "nao_trabalhado" só tira o expediente
        // unit_id (03/12/2026): nulo = todas as unidades
        Row: { id: string; tenant_id: string; day: string; name: string; tipo: "feriado" | "nao_trabalhado"; unit_id: string | null; created_by: string | null; created_at: string }
        Insert: { id?: string; tenant_id: string; day: string; name: string; tipo?: "feriado" | "nao_trabalhado"; unit_id?: string | null; created_by?: string | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; day?: string; name?: string; tipo?: "feriado" | "nao_trabalhado"; unit_id?: string | null; created_by?: string | null; created_at?: string }
        Relationships: []
      }
      sdpo_programas: {
        Row: { id: string; tenant_id: string; name: string; active: boolean; created_at: string }
        Insert: { id?: string; tenant_id: string; name: string; active?: boolean; created_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; active?: boolean; created_at?: string }
        Relationships: []
      }
      sdpo_pilares: {
        Row: { id: string; tenant_id: string; name: string; active: boolean; created_at: string }
        Insert: { id?: string; tenant_id: string; name: string; active?: boolean; created_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; active?: boolean; created_at?: string }
        Relationships: []
      }
      sdpo_secoes: {
        Row: { id: string; tenant_id: string; name: string; active: boolean; created_at: string }
        Insert: { id?: string; tenant_id: string; name: string; active?: boolean; created_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; active?: boolean; created_at?: string }
        Relationships: []
      }
      sdpo_blocos: {
        Row: { id: string; tenant_id: string; programa_id: string | null; pilar_id: string; secao_id: string; name: string; code: string | null; active: boolean; created_at: string }
        Insert: { id?: string; tenant_id: string; programa_id?: string | null; pilar_id: string; secao_id: string; name: string; code?: string | null; active?: boolean; created_at?: string }
        Update: { id?: string; tenant_id?: string; programa_id?: string | null; pilar_id?: string; secao_id?: string; name?: string; code?: string | null; active?: boolean; created_at?: string }
        Relationships: []
      }
      sdpo_itens: {
        Row: { id: string; tenant_id: string; programa_id: string | null; pilar_id: string; secao_id: string; bloco_id: string | null; name: string; code: string | null; active: boolean; created_at: string }
        Insert: { id?: string; tenant_id: string; programa_id?: string | null; pilar_id: string; secao_id: string; bloco_id?: string | null; name: string; code?: string | null; active?: boolean; created_at?: string }
        Update: { id?: string; tenant_id?: string; programa_id?: string | null; pilar_id?: string; secao_id?: string; bloco_id?: string | null; name?: string; code?: string | null; active?: boolean; created_at?: string }
        Relationships: []
      }
      action_kpis: {
        Row: { id: string; tenant_id: string; name: string; active: boolean; created_at: string }
        Insert: { id?: string; tenant_id: string; name: string; active?: boolean; created_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; active?: boolean; created_at?: string }
        Relationships: []
      }
      action_tools: {
        Row: { id: string; tenant_id: string; name: string; active: boolean; created_at: string }
        Insert: { id?: string; tenant_id: string; name: string; active?: boolean; created_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; active?: boolean; created_at?: string }
        Relationships: []
      }
      actions: {
        Row: { id: string; code: number; tenant_id: string; is_sdpo: boolean; pilar_id: string | null; secao_id: string | null; bloco_id: string | null; item_id: string | null; meeting_series_id: string | null; occurrence_id: string | null; kpi_id: string | null; tool_id: string | null; unit_id: string | null; department_id: string | null; subdepartment_id: string | null; requester_id: string | null; problem_statement: string | null; due_date: string | null; priority: Database["public"]["Enums"]["priority_level"]; created_by: string | null; created_at: string; updated_at: string; legacy_pilar: string | null; legacy_secao: string | null; legacy_bloco: string | null; legacy_item: string | null; legacy_requester: string | null; legacy_created_by: string | null; legacy_meeting: string | null; legacy_unit: string | null; legacy_kpi: string | null; legacy_tool: string | null; programa_id: string | null; legacy_programa: string | null }
        // escrita só pelas RPCs (20261203181000_acoes_e_copias_so_por_rpc; excluir continua, só Proprietário)
        Insert: never
        Update: never
        Relationships: []
      }
      action_demandas: {
        Row: { id: string; action_id: string; tenant_id: string; description: string; status: Database["public"]["Enums"]["action_status"]; due_date: string | null; completed_at: string | null; created_at: string; legacy_assignees: string | null }
        // escrita só pelas RPCs do tratamento (20261203180000_tratamento_de_acoes_so_por_rpc)
        Insert: never
        Update: never
        Relationships: []
      }
      demanda_requests: {
        Row: { id: string; tenant_id: string; demanda_id: string; type: string; status: string; requested_by: string | null; new_due_date: string | null; note: string | null; decided_by: string | null; decided_at: string | null; decision_note: string | null; created_at: string; new_assignees: string[] }
        // escrita só pelas RPCs do tratamento (20261203180000_tratamento_de_acoes_so_por_rpc)
        Insert: never
        Update: never
        Relationships: []
      }
      demanda_events: {
        Row: { id: string; tenant_id: string; demanda_id: string; type: string; actor_id: string | null; body: string | null; meta: Json; created_at: string }
        // escrita só pelas RPCs do tratamento (20261203180000_tratamento_de_acoes_so_por_rpc)
        Insert: never
        Update: never
        Relationships: []
      }
      notifications: {
        Row: { id: string; tenant_id: string; user_id: string; type: string; title: string; body: string | null; demanda_id: string | null; planner_board_id: string | null; ticket_id: string | null; comunicado_id: string | null; feed_post_id: string | null; is_read: boolean; created_at: string }
        Insert: { id?: string; tenant_id: string; user_id: string; type: string; title: string; body?: string | null; demanda_id?: string | null; planner_board_id?: string | null; ticket_id?: string | null; comunicado_id?: string | null; feed_post_id?: string | null; is_read?: boolean; created_at?: string }
        Update: { id?: string; tenant_id?: string; user_id?: string; type?: string; title?: string; body?: string | null; demanda_id?: string | null; planner_board_id?: string | null; ticket_id?: string | null; comunicado_id?: string | null; feed_post_id?: string | null; is_read?: boolean; created_at?: string }
        Relationships: []
      }
      action_demanda_assignees: {
        Row: { demanda_id: string; user_id: string; done_requested_at: string | null; completed_at: string | null }
        // escrita só pelas RPCs do tratamento (20261203180000_tratamento_de_acoes_so_por_rpc)
        Insert: never
        Update: never
        Relationships: []
      }
      action_cc: {
        Row: { action_id: string; user_id: string }
        // escrita só pelas RPCs (20261203181000_acoes_e_copias_so_por_rpc)
        Insert: never
        Update: never
        Relationships: []
      }
      action_attachments: {
        Row: { id: string; action_id: string; demanda_id: string | null; event_id: string | null; tenant_id: string; path: string; filename: string; size: number | null; content_type: string | null; uploaded_by: string | null; created_at: string }
        Insert: { id?: string; action_id: string; demanda_id?: string | null; event_id?: string | null; tenant_id: string; path: string; filename: string; size?: number | null; content_type?: string | null; uploaded_by?: string | null; created_at?: string }
        Update: never
        Relationships: []
      }
      ticket_sectors: {
        Row: { id: string; tenant_id: string; name: string; active: boolean; created_at: string }
        Insert: { id?: string; tenant_id: string; name: string; active?: boolean; created_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; active?: boolean; created_at?: string }
        Relationships: []
      }
      ticket_manager_sectors: {
        Row: { id: string; tenant_id: string; user_id: string; sector_id: string; created_at: string }
        Insert: { id?: string; tenant_id: string; user_id: string; sector_id: string; created_at?: string }
        Update: { id?: string; tenant_id?: string; user_id?: string; sector_id?: string; created_at?: string }
        Relationships: []
      }
      ticket_categories: {
        Row: { id: string; tenant_id: string; sector_id: string; name: string; active: boolean; created_at: string }
        Insert: { id?: string; tenant_id: string; sector_id: string; name: string; active?: boolean; created_at?: string }
        Update: { id?: string; tenant_id?: string; sector_id?: string; name?: string; active?: boolean; created_at?: string }
        Relationships: []
      }
      ticket_slas: {
        Row: { id: string; tenant_id: string; category_id: string; priority: Database["public"]["Enums"]["priority_level"] | null; sla_value: number; sla_unit: Database["public"]["Enums"]["ticket_sla_unit"]; created_at: string }
        Insert: { id?: string; tenant_id: string; category_id: string; priority?: Database["public"]["Enums"]["priority_level"] | null; sla_value: number; sla_unit?: Database["public"]["Enums"]["ticket_sla_unit"]; created_at?: string }
        Update: { id?: string; tenant_id?: string; category_id?: string; priority?: Database["public"]["Enums"]["priority_level"] | null; sla_value?: number; sla_unit?: Database["public"]["Enums"]["ticket_sla_unit"]; created_at?: string }
        Relationships: []
      }
      ticket_attachments: {
        Row: { id: string; tenant_id: string; ticket_id: string; comment_id: string | null; path: string; filename: string; size: number | null; content_type: string | null; uploaded_by: string | null; created_at: string }
        Insert: { id?: string; tenant_id: string; ticket_id: string; comment_id?: string | null; path: string; filename: string; size?: number | null; content_type?: string | null; uploaded_by?: string | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; ticket_id?: string; comment_id?: string | null; path?: string; filename?: string; size?: number | null; content_type?: string | null; uploaded_by?: string | null; created_at?: string }
        Relationships: []
      }
      individual_goals: {
        Row: { id: string; tenant_id: string; owner_id: string; name: string; description: string | null; unit: string; direction: Database["public"]["Enums"]["goal_direction"]; partial_pct: number | null; evidence_required: boolean; created_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; owner_id: string; name: string; description?: string | null; unit?: string; direction?: Database["public"]["Enums"]["goal_direction"]; partial_pct?: number | null; evidence_required?: boolean; created_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; owner_id?: string; name?: string; description?: string | null; unit?: string; direction?: Database["public"]["Enums"]["goal_direction"]; partial_pct?: number | null; evidence_required?: boolean; created_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      individual_goal_entries: {
        Row: { id: string; tenant_id: string; goal_id: string; period: string; target_value: number; actual_value: number | null; weight: number; note: string | null; partial_value: number | null; rv_value: number | null; approval_status: Enums<"goal_entry_status">; approved_by: string | null; approved_at: string | null; reproval_note: string | null; created_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; goal_id: string; period: string; target_value: number; actual_value?: number | null; weight?: number; note?: string | null; partial_value?: number | null; rv_value?: number | null; approval_status?: Enums<"goal_entry_status">; approved_by?: string | null; approved_at?: string | null; reproval_note?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; goal_id?: string; period?: string; target_value?: number; actual_value?: number | null; weight?: number; note?: string | null; partial_value?: number | null; rv_value?: number | null; approval_status?: Enums<"goal_entry_status">; approved_by?: string | null; approved_at?: string | null; reproval_note?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      individual_goal_entry_attachments: {
        Row: { id: string; tenant_id: string; entry_id: string; path: string; filename: string; size: number | null; content_type: string | null; uploaded_by: string | null; created_at: string }
        Insert: { id?: string; tenant_id: string; entry_id: string; path: string; filename: string; size?: number | null; content_type?: string | null; uploaded_by?: string | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; entry_id?: string; path?: string; filename?: string; size?: number | null; content_type?: string | null; uploaded_by?: string | null; created_at?: string }
        Relationships: []
      }
      individual_rv_config: {
        Row: { id: string; tenant_id: string; scope: string; position_id: string | null; user_id: string | null; effective_from: string; value: number; created_by: string | null; created_at: string }
        Insert: { id?: string; tenant_id: string; scope: string; position_id?: string | null; user_id?: string | null; effective_from: string; value?: number; created_by?: string | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; scope?: string; position_id?: string | null; user_id?: string | null; effective_from?: string; value?: number; created_by?: string | null; created_at?: string }
        Relationships: []
      }
      // Férias e afastamentos. `discounts_rv` é separado de `kind` de propósito: o
      // tipo diz o que foi, a marcação diz se reduz a remuneração variável daquele
      // mês. Um atestado de um dia e um de trinta não têm o mesmo peso, e isso é
      // política da empresa, não do esquema.
      employee_absences: {
        // `waived` (abonada) entra no histórico e no indicador, mas NÃO pesa na
        // remuneração variável: quem lê para calcular precisa filtrar.
        // `end_date` = 9999-12-31 (SEM_RETORNO) é afastamento/licença sem data de
        // retorno; `motivo` detalha afastamento/licença (AFASTAMENTO_MOTIVO).
        Row: { id: string; tenant_id: string; user_id: string; kind: Database["public"]["Enums"]["absence_kind"]; start_date: string; end_date: string; discounts_rv: boolean; waived: boolean; note: string | null; motivo: string | null; created_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; user_id: string; kind?: Database["public"]["Enums"]["absence_kind"]; start_date: string; end_date: string; discounts_rv?: boolean; waived?: boolean; note?: string | null; motivo?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; user_id?: string; kind?: Database["public"]["Enums"]["absence_kind"]; start_date?: string; end_date?: string; discounts_rv?: boolean; waived?: boolean; note?: string | null; motivo?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      // Catálogo de tipos de absenteísmo. `kind` é a AMARRA com a remuneração
      // variável: `rv_reducer_rules` observa o enum, não este catálogo, então
      // "Atestado médico" e "Atestado odontológico" podem coexistir e contam na
      // mesma faixa de redutor. As flags `requires_*` dizem o que o gestor terá
      // de preencher na confirmação.
      absence_types: {
        Row: { id: string; tenant_id: string; name: string; description: string | null; kind: Database["public"]["Enums"]["absence_kind"]; requires_document: boolean; requires_medical: boolean; requires_companion: boolean; requires_kinship: boolean; discounts_rv_default: boolean; counts_as_absenteeism: boolean; active: boolean; sort: number; abono: boolean; compensacao: boolean; exige_entrevista: boolean; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; name: string; description?: string | null; kind: Database["public"]["Enums"]["absence_kind"]; requires_document?: boolean; requires_medical?: boolean; requires_companion?: boolean; requires_kinship?: boolean; discounts_rv_default?: boolean; counts_as_absenteeism?: boolean; active?: boolean; sort?: number; abono?: boolean; compensacao?: boolean; exige_entrevista?: boolean; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; description?: string | null; kind?: Database["public"]["Enums"]["absence_kind"]; requires_document?: boolean; requires_medical?: boolean; requires_companion?: boolean; requires_kinship?: boolean; discounts_rv_default?: boolean; counts_as_absenteeism?: boolean; active?: boolean; sort?: number; abono?: boolean; compensacao?: boolean; exige_entrevista?: boolean; created_at?: string; updated_at?: string }
        Relationships: []
      }
      // ---- chat interno ----
      // Mensagens são IMUTÁVEIS para o cliente (sem grant de update/delete):
      // editar e apagar saem só por RPC. O select de admin (owner/admin/hr)
      // alcança qualquer conversa por decisão explícita do dono do produto.
      // `chat_messages` e `chat_members` ficam fora do audit_trigger (volume e
      // privacidade); `fts` é generated e não entra nos tipos de escrita.
      chat_channels: {
        Row: { id: string; tenant_id: string; kind: Database["public"]["Enums"]["chat_channel_kind"]; name: string | null; avatar_path: string | null; dm_key: string | null; created_by: string; closed_at: string | null; closed_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; kind: Database["public"]["Enums"]["chat_channel_kind"]; name?: string | null; avatar_path?: string | null; dm_key?: string | null; created_by: string; closed_at?: string | null; closed_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; kind?: Database["public"]["Enums"]["chat_channel_kind"]; name?: string | null; avatar_path?: string | null; dm_key?: string | null; created_by?: string; closed_at?: string | null; closed_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      chat_members: {
        Row: { channel_id: string; user_id: string; tenant_id: string; role: Database["public"]["Enums"]["chat_member_role"]; muted: boolean; last_read_at: string; added_by: string | null; created_at: string }
        Insert: { channel_id: string; user_id: string; tenant_id: string; role?: Database["public"]["Enums"]["chat_member_role"]; muted?: boolean; last_read_at?: string; added_by?: string | null; created_at?: string }
        Update: { channel_id?: string; user_id?: string; tenant_id?: string; role?: Database["public"]["Enums"]["chat_member_role"]; muted?: boolean; last_read_at?: string; added_by?: string | null; created_at?: string }
        Relationships: []
      }
      chat_messages: {
        Row: { id: string; tenant_id: string; channel_id: string; author_id: string; body: string | null; anexo_path: string | null; anexo_nome: string | null; anexo_mime: string | null; edited_at: string | null; deleted_at: string | null; deleted_by: string | null; deleted_admin: boolean; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; channel_id: string; author_id: string; body?: string | null; anexo_path?: string | null; anexo_nome?: string | null; anexo_mime?: string | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; channel_id?: string; author_id?: string; body?: string | null; anexo_path?: string | null; anexo_nome?: string | null; anexo_mime?: string | null; created_at?: string }
        Relationships: []
      }
      // notificacoes = PRÉVIA (toast/aviso do navegador); som é separado
      chat_settings: {
        Row: { user_id: string; tenant_id: string; notificacoes: boolean; som: boolean; status: Database["public"]["Enums"]["chat_user_status"]; updated_at: string }
        Insert: { user_id: string; tenant_id: string; notificacoes?: boolean; som?: boolean; status?: Database["public"]["Enums"]["chat_user_status"]; updated_at?: string }
        Update: { user_id?: string; tenant_id?: string; notificacoes?: boolean; som?: boolean; status?: Database["public"]["Enums"]["chat_user_status"]; updated_at?: string }
        Relationships: []
      }
      chat_bans: {
        Row: { id: string; tenant_id: string; user_id: string; banned_by: string; reason: string | null; created_at: string }
        Insert: { id?: string; tenant_id: string; user_id: string; banned_by: string; reason?: string | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; user_id?: string; banned_by?: string; reason?: string | null; created_at?: string }
        Relationships: []
      }
      // Tabela CID-10 oficial (DATASUS), catálogo GLOBAL sem tenant: J11.0
      // significa a mesma coisa em qualquer empresa. Somente leitura pelo app;
      // a carga vem de supabase/seed/cid10.sql.
      cid10: {
        Row: { code: string; description: string }
        Insert: { code: string; description: string }
        Update: { code?: string; description?: string }
        Relationships: []
      }
      // Banco de conhecimento (18/11/2026): manual dos módulos, GLOBAL (sem
      // tenant). Lê quem está logado (rascunho só o super admin); escreve só o
      // super admin. `modulo` é a key de src/lib/modules.ts, nulo = geral.
      // Sugestões (19/11/2026): comunidade ÚNICA entre empresas. O cliente só
      // LÊ; toda escrita passa pelas RPCs sugestao_*. `texto_moderado` dos
      // comentários fica fora do grant de leitura, e por isso fora do Row.
      sugestoes: {
        Row: { id: string; tenant_id: string | null; autor_id: string | null; autor_nome: string; empresa_nome: string; titulo: string; descricao: string; modulo: string | null; imagens: string[]; status: Database["public"]["Enums"]["sugestao_status"]; status_em: string; resposta: string | null; resposta_em: string | null; resposta_por_nome: string | null; duplicada_de: string | null; artigo_slug: string | null; oculta: boolean; oculta_motivo: string | null; curtidas: number; comentarios: number; created_at: string; updated_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      sugestao_curtidas: {
        Row: { sugestao_id: string; user_id: string; user_nome: string; empresa_nome: string; created_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      sugestao_comentarios: {
        Row: { id: string; sugestao_id: string; tenant_id: string | null; autor_id: string | null; autor_nome: string; empresa_nome: string; texto: string | null; oculto: boolean; editado_em: string | null; created_at: string; updated_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      sugestao_seguidores: {
        Row: { sugestao_id: string; user_id: string; segue: boolean; created_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      formularios: {
        Row: { id: string; tenant_id: string; criado_por: string | null; titulo: string; descricao: string | null; campos: Json; status: string; anonimo: boolean; privado: boolean; varias_respostas: boolean; permite_editar: boolean; prazo: string | null; mensagem_final: string | null; publico_todos: boolean; publico_niveis: string[]; publico_cargos: string[]; publico_pessoas: string[]; unidades: string[]; publicado_em: string | null; encerrado_em: string | null; avisado_em: string | null; created_at: string; updated_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      formulario_respostas: {
        Row: { id: string; formulario_id: string; tenant_id: string; respondente_id: string | null; respondente_nome: string | null; unidade_id: string | null; respostas: Json; arquivos: string[]; enviada_em: string; editada_em: string | null }
        Insert: never
        Update: never
        Relationships: []
      }
      formulario_respondentes: {
        Row: { formulario_id: string; user_id: string; respostas: number }
        Insert: never
        Update: never
        Relationships: []
      }
      conhecimento_artigos: {
        Row: { id: string; slug: string; modulo: string | null; titulo: string; resumo: string | null; conteudo: string; ordem: number; publicado: boolean; created_by: string | null; updated_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; slug: string; modulo?: string | null; titulo: string; resumo?: string | null; conteudo?: string; ordem?: number; publicado?: boolean; created_at?: string; updated_at?: string }
        Update: { slug?: string; modulo?: string | null; titulo?: string; resumo?: string | null; conteudo?: string; ordem?: number; publicado?: boolean }
        Relationships: []
      }
      // Quem recebe o comunicado de não comparecimento. Guarda e-mail e não
      // `user_id` de propósito: quem precisa saber costuma ser gente de fora do
      // organograma (portaria, contabilidade, transporte). `unit_id` nulo recebe
      // de todas as unidades.
      absenteismo_email_recipients: {
        // Desde 16/11/2026 cada linha é uma regra: `email` (avulso), `hierarquia`
        // (nível + alcance cadeia/unidade) ou `cargo`. Quem recebe de fato é
        // resolvido no envio pela RPC `absenteismo_destinatarios`. Desde 08/12/2026
        // também `marca` (DP, Área de Gente, Segurança) e `pessoa`, e cada regra
        // diz as etapas: aviso da ausência, decisão do DP e resumo diário.
        Row: { id: string; tenant_id: string; unit_id: string | null; tipo: "email" | "hierarquia" | "cargo" | "marca" | "pessoa"; email: string | null; name: string | null; hierarchy_level_id: string | null; alcance: "cadeia" | "unidade" | null; position_id: string | null; marca: "dp" | "gente" | "seguranca" | null; user_id: string | null; recebe_aviso: boolean; recebe_decisao: boolean; recebe_resumo: boolean; active: boolean; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; unit_id?: string | null; tipo?: "email" | "hierarquia" | "cargo" | "marca" | "pessoa"; email?: string | null; name?: string | null; hierarchy_level_id?: string | null; alcance?: "cadeia" | "unidade" | null; position_id?: string | null; marca?: "dp" | "gente" | "seguranca" | null; user_id?: string | null; recebe_aviso?: boolean; recebe_decisao?: boolean; recebe_resumo?: boolean; active?: boolean; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; unit_id?: string | null; tipo?: "email" | "hierarquia" | "cargo" | "marca" | "pessoa"; email?: string | null; name?: string | null; hierarchy_level_id?: string | null; alcance?: "cadeia" | "unidade" | null; position_id?: string | null; marca?: "dp" | "gente" | "seguranca" | null; user_id?: string | null; recebe_aviso?: boolean; recebe_decisao?: boolean; recebe_resumo?: boolean; active?: boolean; created_at?: string; updated_at?: string }
        Relationships: []
      }
      // O PROCESSO do absenteísmo, separado do fato acima. `employee_absences`
      // é o que a remuneração variável lê e não tem status: uma linha lá já
      // vale. Aqui mora o caminho até ela (registro do não comparecimento,
      // confirmação do motivo, decisão do RH) e o carimbo de época.
      //
      // Não existe CID nesta tabela de propósito: a tela faz `select("*")` e o
      // dado clínico chegaria ao navegador de todo gestor com alçada. Ele vive
      // em `absenteismo_atestados`, lido só pela RPC `absenteismo_atestado`.
      absenteismo_lancamentos: {
        Row: { id: string; tenant_id: string; user_id: string; status: Database["public"]["Enums"]["absenteismo_status"]; occurred_on: string; reported_at: string; reason_note: string | null; absence_type_id: string | null; snap_type_name: string | null; snap_kind: Database["public"]["Enums"]["absence_kind"] | null; snap_requires_document: boolean; snap_requires_medical: boolean; snap_requires_companion: boolean; snap_requires_kinship: boolean; snap_discounts_rv_default: boolean; start_date: string | null; end_date: string | null; discounts_rv: boolean | null; note: string | null; kinship_of_deceased: string | null; work_accident: boolean; certificate_kind: string | null; waived: boolean; tratamento: "abono" | "compensacao" | "desconto" | null; hours_start: string | null; hours_end: string | null; partial_day: boolean; primeiro_dia: "integral" | "trabalhou" | "parcial"; ausencia_inicio: string | null; ausente_ate: string | null; snap_full_name: string | null; snap_employee_code: string | null; snap_department_id: string | null; snap_department_name: string | null; snap_subdepartment_id: string | null; snap_subdepartment_name: string | null; snap_position_id: string | null; snap_position_name: string | null; snap_manager_id: string | null; snap_manager_name: string | null; snap_unit_id: string | null; snap_unit_name: string | null; doc_path: string | null; doc_filename: string | null; doc_size: number | null; doc_content_type: string | null; doc_uploaded_at: string | null; doc_uploaded_by: string | null; created_by: string; submitted_at: string | null; decided_at: string | null; decided_by: string | null; decision_note: string | null; cancelled_at: string | null; cancelled_by: string | null; cancel_note: string | null; email_status: string | null; email_at: string | null; absence_id: string | null; importado: boolean; comunicado_importado_por: string | null; falta_continua: boolean; rever_em: string | null; falta_encerrada_no_desligamento: boolean; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; user_id: string; status?: Database["public"]["Enums"]["absenteismo_status"]; occurred_on: string; reported_at?: string; reason_note?: string | null; absence_type_id?: string | null; snap_type_name?: string | null; snap_kind?: Database["public"]["Enums"]["absence_kind"] | null; snap_requires_document?: boolean; snap_requires_medical?: boolean; snap_requires_companion?: boolean; snap_requires_kinship?: boolean; snap_discounts_rv_default?: boolean; start_date?: string | null; end_date?: string | null; discounts_rv?: boolean | null; note?: string | null; kinship_of_deceased?: string | null; work_accident?: boolean; certificate_kind?: string | null; waived?: boolean; tratamento?: "abono" | "compensacao" | "desconto" | null; hours_start?: string | null; hours_end?: string | null; partial_day?: boolean; primeiro_dia?: "integral" | "trabalhou" | "parcial"; ausente_ate?: string | null; snap_full_name?: string | null; snap_employee_code?: string | null; snap_department_id?: string | null; snap_department_name?: string | null; snap_subdepartment_id?: string | null; snap_subdepartment_name?: string | null; snap_position_id?: string | null; snap_position_name?: string | null; snap_manager_id?: string | null; snap_manager_name?: string | null; snap_unit_id?: string | null; snap_unit_name?: string | null; doc_path?: string | null; doc_filename?: string | null; doc_size?: number | null; doc_content_type?: string | null; doc_uploaded_at?: string | null; doc_uploaded_by?: string | null; created_by: string; submitted_at?: string | null; decided_at?: string | null; decided_by?: string | null; decision_note?: string | null; cancelled_at?: string | null; cancelled_by?: string | null; cancel_note?: string | null; email_status?: string | null; email_at?: string | null; absence_id?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; user_id?: string; status?: Database["public"]["Enums"]["absenteismo_status"]; occurred_on?: string; reported_at?: string; reason_note?: string | null; absence_type_id?: string | null; snap_type_name?: string | null; snap_kind?: Database["public"]["Enums"]["absence_kind"] | null; snap_requires_document?: boolean; snap_requires_medical?: boolean; snap_requires_companion?: boolean; snap_requires_kinship?: boolean; snap_discounts_rv_default?: boolean; start_date?: string | null; end_date?: string | null; discounts_rv?: boolean | null; note?: string | null; kinship_of_deceased?: string | null; work_accident?: boolean; certificate_kind?: string | null; waived?: boolean; tratamento?: "abono" | "compensacao" | "desconto" | null; hours_start?: string | null; hours_end?: string | null; partial_day?: boolean; falta_continua?: boolean; rever_em?: string | null; primeiro_dia?: "integral" | "trabalhou" | "parcial"; ausente_ate?: string | null; snap_full_name?: string | null; snap_employee_code?: string | null; snap_department_id?: string | null; snap_department_name?: string | null; snap_subdepartment_id?: string | null; snap_subdepartment_name?: string | null; snap_position_id?: string | null; snap_position_name?: string | null; snap_manager_id?: string | null; snap_manager_name?: string | null; snap_unit_id?: string | null; snap_unit_name?: string | null; doc_path?: string | null; doc_filename?: string | null; doc_size?: number | null; doc_content_type?: string | null; doc_uploaded_at?: string | null; doc_uploaded_by?: string | null; created_by?: string; submitted_at?: string | null; decided_at?: string | null; decided_by?: string | null; decision_note?: string | null; cancelled_at?: string | null; cancelled_by?: string | null; cancel_note?: string | null; email_status?: string | null; email_at?: string | null; absence_id?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      // O dado clínico, 1:1 com o lançamento e fora do `audit_trigger` de
      // propósito: CID em Logs do sistema viraria histórico permanente numa
      // tela genérica. A LEITURA é pela RPC; este tipo existe para a ESCRITA
      // durante a confirmação.
      absenteismo_atestados: {
        // As horas NÃO estão aqui de propósito: horário de entrada e saída não é
        // diagnóstico, e vale para falta parcial também. Elas moram no
        // lançamento desde a migração 20260817100000.
        Row: { lancamento_id: string; tenant_id: string; cid_code: string | null; cid_description: string | null; doctor_name: string | null; doctor_crm: string | null; facility: string | null; issued_on: string | null; days_off: number | null; companion_name: string | null; updated_by: string | null; created_at: string; updated_at: string }
        Insert: { lancamento_id: string; tenant_id: string; cid_code?: string | null; cid_description?: string | null; doctor_name?: string | null; doctor_crm?: string | null; facility?: string | null; issued_on?: string | null; days_off?: number | null; companion_name?: string | null; updated_by?: string | null; created_at?: string; updated_at?: string }
        Update: { lancamento_id?: string; tenant_id?: string; cid_code?: string | null; cid_description?: string | null; doctor_name?: string | null; doctor_crm?: string | null; facility?: string | null; issued_on?: string | null; days_off?: number | null; companion_name?: string | null; updated_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      // Cada tentativa de comunicado. Existe porque não há fila, retry nem
      // retorno de bounce: sem este registro, um e-mail que não chegou é
      // indistinguível de um que nunca foi tentado.
      absenteismo_emails: {
        Row: { id: string; tenant_id: string; lancamento_id: string; event: string; to_emails: string[]; status: string; error: string | null; sent_by: string | null; sent_at: string }
        Insert: { id?: string; tenant_id: string; lancamento_id: string; event: string; to_emails?: string[]; status: string; error?: string | null; sent_by?: string | null; sent_at?: string }
        Update: { id?: string; tenant_id?: string; lancamento_id?: string; event?: string; to_emails?: string[]; status?: string; error?: string | null; sent_by?: string | null; sent_at?: string }
        Relationships: []
      }
      // Um resumo diário por empresa e horário (12:00, 18:00): trava contra
      // repetir e histórico do envio. Só o servidor (service role) mexe.
      absenteismo_resumos: {
        Row: { id: string; tenant_id: string; slot: string; de: string; criado_em: string; itens: number; destinatarios: number; enviados: number; erro: string | null }
        Insert: never
        Update: { enviados?: number; erro?: string | null }
        Relationships: []
      }
      // "Lançado no ponto" da falta abonada e aprovada (aba Abonos no ponto).
      // Lê quem vê a fila do DP; escrita SÓ pela RPC absenteismo_marcar_ponto
      // (o grant de authenticated é só select).
      absenteismo_ponto: {
        Row: { id: string; tenant_id: string; lancamento_id: string; lancado_por: string | null; lancado_em: string }
        Insert: never
        Update: never
        Relationships: []
      }
      // cada marca no ponto, sem apagar (LUIZ, 27/11/2026); escrita só por absenteismo_marcar_ponto
      absenteismo_ponto_historico: {
        Row: { id: string; tenant_id: string; lancamento_id: string; acao: "lancado" | "desfeito" | "retirado"; por: string | null; em: string }
        Insert: never
        Update: never
        Relationships: []
      }
      // Contratos ENCERRADOS do colaborador (vínculos anteriores, com outra
      // matrícula). A importação em lote arquiva aqui ao detectar recontratação,
      // e as importações de férias/punições/RV consultam para aceitar
      // lançamento de histórico pela matrícula antiga.
      employee_contracts: {
        Row: { id: string; tenant_id: string; user_id: string; employee_code: string | null; admission_date: string | null; dismissed_at: string | null; department_id: string | null; subdepartment_id: string | null; position_id: string | null; position_level_id: string | null; source: string; created_at: string }
        Insert: { id?: string; tenant_id: string; user_id: string; employee_code?: string | null; admission_date?: string | null; dismissed_at?: string | null; department_id?: string | null; subdepartment_id?: string | null; position_id?: string | null; position_level_id?: string | null; source?: string; created_at?: string }
        Update: { id?: string; tenant_id?: string; user_id?: string; employee_code?: string | null; admission_date?: string | null; dismissed_at?: string | null; department_id?: string | null; subdepartment_id?: string | null; position_id?: string | null; position_level_id?: string | null; source?: string; created_at?: string }
        Relationships: []
      }
      // ---- férias ----
      // O PROCESSO da previsão de férias (solicitação -> aprovação do gestor ->
      // efetivação do DP). Escrita SÓ por RPC (ferias_solicitar, ferias_lancar,
      // ferias_decidir, ferias_efetivar...): Insert/Update `never` descrevem o
      // privilégio real, o grant de authenticated é só select/delete. O FATO
      // continua em `employee_absences` (kind 'ferias'), criado na efetivação.
      ferias_solicitacoes: {
        Row: { id: string; tenant_id: string; user_id: string; status: Database["public"]["Enums"]["ferias_status"]; start_date: string; end_date: string; dias: number; abono_dias: number; adiantar_decimo_terceiro: boolean; aquisitivo_inicio: string; aquisitivo_fim: string; snap_admission_date: string; reagendada_de: string | null; snap_full_name: string | null; snap_employee_code: string | null; snap_department_id: string | null; snap_department_name: string | null; snap_subdepartment_id: string | null; snap_subdepartment_name: string | null; snap_position_id: string | null; snap_position_name: string | null; snap_manager_id: string | null; snap_manager_name: string | null; snap_unit_id: string | null; snap_unit_name: string | null; snap_hierarchy_name: string | null; created_by: string; lancada_pelo_gestor: boolean; decided_at: string | null; decided_by: string | null; decision_note: string | null; efetivada_at: string | null; efetivada_by: string | null; efetivacao_note: string | null; cancelled_at: string | null; cancelled_by: string | null; cancel_note: string | null; absence_id: string | null; em_dobro: boolean; justificativa_dobro: string | null; abono_fora_prazo: boolean; decimo_fora_prazo: boolean; excecao: boolean; excecao_motivo: string | null; excecao_doc_path: string | null; excecao_doc_nome: string | null; excecao_por: string | null; excecao_em: string | null; created_at: string; updated_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      // Níveis de hierarquia que NÃO solicitam as próprias férias (o gestor
      // programa por eles). Catálogo simples: escrita direta por policy
      // (owner/admin/hr), no molde de absence_types.
      ferias_niveis_bloqueados: {
        // sem_decimo (27/11/2026): o nível não escolhe o adiantamento do 13º (estagiário)
        Row: { tenant_id: string; hierarchy_level_id: string; created_at: string; sem_decimo: boolean }
        Insert: { tenant_id: string; hierarchy_level_id: string; created_at?: string; sem_decimo?: boolean }
        Update: { sem_decimo?: boolean }
        Relationships: []
      }
      // níveis que não tiram férias (aprendiz, LUIZ 27/11/2026): fora de todo o módulo Férias
      ferias_niveis_sem_ferias: {
        Row: { tenant_id: string; hierarchy_level_id: string; created_at: string }
        Insert: { tenant_id: string; hierarchy_level_id: string; created_at?: string }
        Update: never
        Relationships: []
      }
      // Parâmetros do módulo por empresa (uma linha por tenant; sem linha = padrões).
      // Lê quem é da empresa; grava o DP. Antecedência mínima por quem lança
      // (ferias_checar_antecedencia): `antecedencia_minima_dias` = o colaborador,
      // `antecedencia_gestor_dias` = o gestor, `antecedencia_dp_dias` = o DP.
      ferias_config: {
        // `abono_fora_prazo`/`decimo_fora_prazo`: 'alerta' | 'bloquear' (o pedido do
        // colaborador fora do prazo legal; ferias_aplicar_prazos_legais)
        Row: { id: string; tenant_id: string; antecedencia_minima_dias: number; antecedencia_gestor_dias: number; antecedencia_dp_dias: number; abono_fora_prazo: string; decimo_fora_prazo: string; decimo_prazo: string; updated_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; antecedencia_minima_dias?: number; antecedencia_gestor_dias?: number; antecedencia_dp_dias?: number; abono_fora_prazo?: string; decimo_fora_prazo?: string; decimo_prazo?: string; updated_by?: string | null; created_at?: string; updated_at?: string }
        Update: { antecedencia_minima_dias?: number; antecedencia_gestor_dias?: number; antecedencia_dp_dias?: number; abono_fora_prazo?: string; decimo_fora_prazo?: string; decimo_prazo?: string; updated_by?: string | null; updated_at?: string }
        Relationships: []
      }
      // ---- importação de colaboradores (LUIZ, 26/11/2026) ----
      // Códigos de empresa do arquivo do Domínio e domínios do e-mail
      // corporativo. Leitura de membro; escrita de owner/admin/DP.
      importacao_config: {
        Row: { id: string; tenant_id: string; empresas_dominio: Json; dominios_email_corporativo: string[]; updated_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; empresas_dominio?: Json; dominios_email_corporativo?: string[]; updated_by?: string | null; created_at?: string; updated_at?: string }
        Update: { empresas_dominio?: Json; dominios_email_corporativo?: string[]; updated_by?: string | null; updated_at?: string }
        Relationships: []
      }
      // Sugestões da importação: a hierarquia de cada função e o gestor de
      // cada subsetor por unidade. Quem importa confirma.
      regra_funcao_hierarquia: {
        Row: { id: string; tenant_id: string; position_id: string; hierarchy_level_id: string; updated_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; position_id: string; hierarchy_level_id: string; updated_by?: string | null; created_at?: string; updated_at?: string }
        Update: { hierarchy_level_id?: string; updated_by?: string | null; updated_at?: string }
        Relationships: []
      }
      // Equipes do setor: as funções da carteira de cada setor (nome base, sem o
      // nível). Sem linha ou lista vazia, o setor inteiro aparece.
      equipe_setor_config: {
        Row: { id: string; tenant_id: string; department_id: string; funcoes: string[]; updated_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; department_id: string; funcoes?: string[]; updated_by?: string | null; created_at?: string; updated_at?: string }
        Update: { funcoes?: string[]; updated_by?: string | null; updated_at?: string }
        Relationships: []
      }
      regra_subsetor_gestor: {
        Row: { id: string; tenant_id: string; subdepartment_id: string; unit_id: string; manager_id: string; updated_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; subdepartment_id: string; unit_id: string; manager_id: string; updated_by?: string | null; created_at?: string; updated_at?: string }
        Update: { manager_id?: string; updated_by?: string | null; updated_at?: string }
        Relationships: []
      }
      // Dedup do varredor semanal de vencimento (cron): cada (pessoa,
      // aquisitivo, tipo) avisa uma vez. Escrita só pela função do cron.
      ferias_alertas_enviados: {
        Row: { tenant_id: string; user_id: string; aquisitivo_inicio: string; tipo: string; sent_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      // ---- redutores da remuneração variável ----
      // O catálogo de punições e as REGRAS são configuração: leitura para
      // qualquer membro. `employee_sanctions` é dado disciplinar, e a leitura é
      // owner/admin/manager — a tela de Metas chega nele pelo service client e
      // manda ao cliente só o percentual, nunca a lista.
      // O que a empresa considera falta, com a GRAVIDADE junto: ela é do
      // catálogo e não do lançamento, senão o mesmo atraso seria leve para um
      // gestor e grave para outro. `code` é o número do regulamento, que o
      // documento assinado precisa citar.
      infraction_types: {
        Row: { id: string; tenant_id: string; code: string; name: string; description: string | null; severity: Database["public"]["Enums"]["infraction_severity"]; active: boolean; sort: number; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; code: string; name: string; description?: string | null; severity?: Database["public"]["Enums"]["infraction_severity"]; active?: boolean; sort?: number; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; code?: string; name?: string; description?: string | null; severity?: Database["public"]["Enums"]["infraction_severity"]; active?: boolean; sort?: number; created_at?: string; updated_at?: string }
        Relationships: []
      }
      sanction_types: {
        Row: { id: string; tenant_id: string; name: string; active: boolean; sort: number; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; name: string; active?: boolean; sort?: number; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; active?: boolean; sort?: number; created_at?: string; updated_at?: string }
        Relationships: []
      }
      employee_sanctions: {
        Row: { id: string; tenant_id: string; user_id: string; sanction_type_id: string; occurred_on: string; note: string | null; created_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; user_id: string; sanction_type_id: string; occurred_on: string; note?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; user_id?: string; sanction_type_id?: string; occurred_on?: string; note?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      // O PROCESSO da punição, separado do fato acima. `employee_sanctions` é o
      // que reduz remuneração variável e não tem status: uma linha lá já vale.
      // Aqui mora o caminho até ela (rascunho, envio, decisão do RH) e o
      // carimbo de época, congelado pelo trigger ao sair do rascunho, para o
      // papel assinado continuar batendo com o registro.
      //
      // Não existe `cpf` nesta tabela de propósito: ela é legível pelo gestor
      // de equipe, e uma coluna dessas entregaria CPF a dezenas de pessoas pelo
      // PostgREST. O documento lê o CPF pela RPC `punicao_documento`.
      punicao_lancamentos: {
        Row: { id: string; tenant_id: string; user_id: string; status: Database["public"]["Enums"]["punicao_status"]; applied_on: string | null; infraction_type_id: string | null; infraction_code: string | null; infraction_name: string | null; infraction_description: string | null; severity: Database["public"]["Enums"]["infraction_severity"] | null; sanction_type_id: string | null; sanction_name: string | null; extra_info: string | null; snap_full_name: string | null; snap_employee_code: string | null; snap_department_id: string | null; snap_department_name: string | null; snap_subdepartment_id: string | null; snap_subdepartment_name: string | null; snap_position_id: string | null; snap_position_name: string | null; snap_manager_id: string | null; snap_manager_name: string | null; snap_unit_id: string | null; snap_unit_name: string | null; signed_path: string | null; signed_filename: string | null; signed_size: number | null; signed_content_type: string | null; signed_uploaded_at: string | null; signed_uploaded_by: string | null; created_by: string; submitted_at: string | null; decided_at: string | null; decided_by: string | null; decision_note: string | null; cancelled_at: string | null; cancelled_by: string | null; cancel_note: string | null; sanction_id: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; user_id: string; status?: Database["public"]["Enums"]["punicao_status"]; applied_on?: string | null; infraction_type_id?: string | null; infraction_code?: string | null; infraction_name?: string | null; infraction_description?: string | null; severity?: Database["public"]["Enums"]["infraction_severity"] | null; sanction_type_id?: string | null; sanction_name?: string | null; extra_info?: string | null; snap_full_name?: string | null; snap_employee_code?: string | null; snap_department_id?: string | null; snap_department_name?: string | null; snap_subdepartment_id?: string | null; snap_subdepartment_name?: string | null; snap_position_id?: string | null; snap_position_name?: string | null; snap_manager_id?: string | null; snap_manager_name?: string | null; snap_unit_id?: string | null; snap_unit_name?: string | null; signed_path?: string | null; signed_filename?: string | null; signed_size?: number | null; signed_content_type?: string | null; signed_uploaded_at?: string | null; signed_uploaded_by?: string | null; created_by: string; submitted_at?: string | null; decided_at?: string | null; decided_by?: string | null; decision_note?: string | null; cancelled_at?: string | null; cancelled_by?: string | null; cancel_note?: string | null; sanction_id?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; user_id?: string; status?: Database["public"]["Enums"]["punicao_status"]; applied_on?: string | null; infraction_type_id?: string | null; infraction_code?: string | null; infraction_name?: string | null; infraction_description?: string | null; severity?: Database["public"]["Enums"]["infraction_severity"] | null; sanction_type_id?: string | null; sanction_name?: string | null; extra_info?: string | null; snap_full_name?: string | null; snap_employee_code?: string | null; snap_department_id?: string | null; snap_department_name?: string | null; snap_subdepartment_id?: string | null; snap_subdepartment_name?: string | null; snap_position_id?: string | null; snap_position_name?: string | null; snap_manager_id?: string | null; snap_manager_name?: string | null; snap_unit_id?: string | null; snap_unit_name?: string | null; signed_path?: string | null; signed_filename?: string | null; signed_size?: number | null; signed_content_type?: string | null; signed_uploaded_at?: string | null; signed_uploaded_by?: string | null; created_by?: string; submitted_at?: string | null; decided_at?: string | null; decided_by?: string | null; decision_note?: string | null; cancelled_at?: string | null; cancelled_by?: string | null; cancel_note?: string | null; sanction_id?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      rv_reducer_rules: {
        Row: { id: string; tenant_id: string; name: string; source: Database["public"]["Enums"]["rv_reducer_source"]; absence_kind: Database["public"]["Enums"]["absence_kind"] | null; absence_kinds: Database["public"]["Enums"]["absence_kind"][]; sanction_type_id: string | null; active: boolean; sort: number; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; name: string; source: Database["public"]["Enums"]["rv_reducer_source"]; absence_kind?: Database["public"]["Enums"]["absence_kind"] | null; absence_kinds?: Database["public"]["Enums"]["absence_kind"][]; sanction_type_id?: string | null; active?: boolean; sort?: number; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; source?: Database["public"]["Enums"]["rv_reducer_source"]; absence_kind?: Database["public"]["Enums"]["absence_kind"] | null; absence_kinds?: Database["public"]["Enums"]["absence_kind"][]; sanction_type_id?: string | null; active?: boolean; sort?: number; created_at?: string; updated_at?: string }
        Relationships: []
      }
      rv_reducer_bands: {
        Row: { id: string; rule_id: string; tenant_id: string; min_qtd: number; max_qtd: number | null; reduction_pct: number; created_at: string }
        Insert: { id?: string; rule_id: string; tenant_id: string; min_qtd?: number; max_qtd?: number | null; reduction_pct: number; created_at?: string }
        Update: { id?: string; rule_id?: string; tenant_id?: string; min_qtd?: number; max_qtd?: number | null; reduction_pct?: number; created_at?: string }
        Relationships: []
      }
      // ---- congelamento da competência ----
      // `rv_period_locks` guarda SÓ as competências fechadas: reabrir apaga a
      // linha, e quem fechou/reabriu fica em `audit_logs`.
      rv_period_locks: {
        Row: { id: string; tenant_id: string; period: string; locked_at: string; locked_by: string | null; note: string | null; closed_entry_ids: string[] }
        Insert: { id?: string; tenant_id: string; period: string; locked_at?: string; locked_by?: string | null; note?: string | null; closed_entry_ids?: string[] }
        Update: { id?: string; tenant_id?: string; period?: string; locked_at?: string; locked_by?: string | null; note?: string | null; closed_entry_ids?: string[] }
        Relationships: []
      }
      // O retrato dos três números que vêm de fora do lançamento da meta, um por
      // colaborador que tinha pote na competência. `detail` traz os motivos do
      // corte, para o aviso da tela continuar explicando o valor menor.
      // as colunas de vínculo (setor, função, gestor, unidades) são o carimbo da
      // época do fechamento; nulas em retratos anteriores ao carimbo
      rv_period_snapshots: {
        Row: { id: string; tenant_id: string; period: string; user_id: string; rv_full: number; prop_factor: number; reducer_pct: number; pool: number; detail: Json; created_at: string; department_id: string | null; subdepartment_id: string | null; position_id: string | null; manager_id: string | null; unit_ids: string[] }
        Insert: { id?: string; tenant_id: string; period: string; user_id: string; rv_full: number; prop_factor?: number; reducer_pct?: number; pool: number; detail?: Json; created_at?: string; department_id?: string | null; subdepartment_id?: string | null; position_id?: string | null; manager_id?: string | null; unit_ids?: string[] }
        Update: { id?: string; tenant_id?: string; period?: string; user_id?: string; rv_full?: number; prop_factor?: number; reducer_pct?: number; pool?: number; detail?: Json; created_at?: string; department_id?: string | null; subdepartment_id?: string | null; position_id?: string | null; manager_id?: string | null; unit_ids?: string[] }
        Relationships: []
      }
      // ---- Planner (kanban) ----
      // Três círculos de acesso, resolvidos pelas funções my_*_planner_board_ids:
      // dono (created_by), participante (dono ∪ membros) e visível (participante
      // ∪ gestor de qualquer participante, leitura). `board_id` é denormalizado
      // em tasks/assignees para a RLS resolver em um salto. `position` é inteiro
      // esparso (passo 1024); a ordenação é decisão de aplicação.
      planner_boards: {
        Row: { id: string; tenant_id: string; name: string; description: string | null; created_by: string; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; name: string; description?: string | null; created_by: string; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; description?: string | null; created_by?: string; created_at?: string; updated_at?: string }
        Relationships: []
      }
      planner_board_members: {
        Row: { id: string; board_id: string; user_id: string; tenant_id: string; added_by: string | null; created_at: string }
        Insert: { id?: string; board_id: string; user_id: string; tenant_id: string; added_by?: string | null; created_at?: string }
        Update: { id?: string; board_id?: string; user_id?: string; tenant_id?: string; added_by?: string | null; created_at?: string }
        Relationships: []
      }
      planner_buckets: {
        Row: { id: string; tenant_id: string; board_id: string; name: string; position: number; color: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; board_id: string; name: string; position: number; color?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; board_id?: string; name?: string; position?: number; color?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      // v2: `progress` é a fonte de verdade do estado (completed_at virou
      // carimbo de quando concluiu); `recurrence` clona a tarefa ao concluir;
      // `due_notified_at` é o dedupe do cron de prazos.
      planner_tasks: {
        Row: { id: string; tenant_id: string; board_id: string; bucket_id: string; title: string; description: string | null; start_date: string | null; due_date: string | null; priority: Database["public"]["Enums"]["priority_level"] | null; progress: Database["public"]["Enums"]["planner_progress"]; recurrence: Database["public"]["Enums"]["planner_recurrence"]; completed_at: string | null; due_notified_at: string | null; position: number; created_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; board_id: string; bucket_id: string; title: string; description?: string | null; start_date?: string | null; due_date?: string | null; priority?: Database["public"]["Enums"]["priority_level"] | null; progress?: Database["public"]["Enums"]["planner_progress"]; recurrence?: Database["public"]["Enums"]["planner_recurrence"]; completed_at?: string | null; due_notified_at?: string | null; position: number; created_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; board_id?: string; bucket_id?: string; title?: string; description?: string | null; start_date?: string | null; due_date?: string | null; priority?: Database["public"]["Enums"]["priority_level"] | null; progress?: Database["public"]["Enums"]["planner_progress"]; recurrence?: Database["public"]["Enums"]["planner_recurrence"]; completed_at?: string | null; due_notified_at?: string | null; position?: number; created_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      planner_labels: {
        Row: { id: string; tenant_id: string; board_id: string; name: string; color: string; created_at: string }
        Insert: { id?: string; tenant_id: string; board_id: string; name: string; color: string; created_at?: string }
        Update: { id?: string; tenant_id?: string; board_id?: string; name?: string; color?: string; created_at?: string }
        Relationships: []
      }
      planner_task_labels: {
        Row: { task_id: string; label_id: string; tenant_id: string; board_id: string }
        Insert: { task_id: string; label_id: string; tenant_id: string; board_id: string }
        Update: { task_id?: string; label_id?: string; tenant_id?: string; board_id?: string }
        Relationships: []
      }
      planner_checklist_items: {
        Row: { id: string; tenant_id: string; board_id: string; task_id: string; title: string; done: boolean; position: number; created_at: string }
        Insert: { id?: string; tenant_id: string; board_id: string; task_id: string; title: string; done?: boolean; position: number; created_at?: string }
        Update: { id?: string; tenant_id?: string; board_id?: string; task_id?: string; title?: string; done?: boolean; position?: number; created_at?: string }
        Relationships: []
      }
      // comentário: só o autor apaga; histórico (events): append-only, sem
      // policy de update/delete — uma linha de histórico editável não é histórico
      planner_task_comments: {
        Row: { id: string; tenant_id: string; board_id: string; task_id: string; author_id: string; body: string; created_at: string }
        Insert: { id?: string; tenant_id: string; board_id: string; task_id: string; author_id: string; body: string; created_at?: string }
        Update: { id?: string; tenant_id?: string; board_id?: string; task_id?: string; author_id?: string; body?: string; created_at?: string }
        Relationships: []
      }
      planner_task_attachments: {
        Row: { id: string; tenant_id: string; board_id: string; task_id: string; file_path: string; file_name: string; mime_type: string | null; size_bytes: number | null; uploaded_by: string | null; created_at: string }
        Insert: { id?: string; tenant_id: string; board_id: string; task_id: string; file_path: string; file_name: string; mime_type?: string | null; size_bytes?: number | null; uploaded_by?: string | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; board_id?: string; task_id?: string; file_path?: string; file_name?: string; mime_type?: string | null; size_bytes?: number | null; uploaded_by?: string | null; created_at?: string }
        Relationships: []
      }
      planner_task_events: {
        Row: { id: string; tenant_id: string; board_id: string; task_id: string; actor_id: string | null; type: string; meta: Json; created_at: string }
        Insert: { id?: string; tenant_id: string; board_id: string; task_id: string; actor_id?: string | null; type: string; meta?: Json; created_at?: string }
        Update: { id?: string; tenant_id?: string; board_id?: string; task_id?: string; actor_id?: string | null; type?: string; meta?: Json; created_at?: string }
        Relationships: []
      }
      planner_task_assignees: {
        Row: { task_id: string; user_id: string; tenant_id: string; board_id: string; created_at: string }
        Insert: { task_id: string; user_id: string; tenant_id: string; board_id: string; created_at?: string }
        Update: { task_id?: string; user_id?: string; tenant_id?: string; board_id?: string; created_at?: string }
        Relationships: []
      }
      area_goals: {
        Row: { id: string; tenant_id: string; department_id: string | null; subdepartment_id: string | null; unit_id: string | null; parent_id: string | null; name: string; description: string | null; unit: string; kind: Database["public"]["Enums"]["area_goal_kind"]; direction: Database["public"]["Enums"]["goal_direction"]; consolidation: Database["public"]["Enums"]["area_consolidation"]; owner_id: string | null; sort: number; created_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; department_id?: string | null; subdepartment_id?: string | null; unit_id?: string | null; parent_id?: string | null; name: string; description?: string | null; unit?: string; kind?: Database["public"]["Enums"]["area_goal_kind"]; direction?: Database["public"]["Enums"]["goal_direction"]; consolidation?: Database["public"]["Enums"]["area_consolidation"]; owner_id?: string | null; sort?: number; created_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; department_id?: string | null; subdepartment_id?: string | null; unit_id?: string | null; parent_id?: string | null; name?: string; description?: string | null; unit?: string; kind?: Database["public"]["Enums"]["area_goal_kind"]; direction?: Database["public"]["Enums"]["goal_direction"]; consolidation?: Database["public"]["Enums"]["area_consolidation"]; owner_id?: string | null; sort?: number; created_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      area_goal_entries: {
        Row: { id: string; tenant_id: string; area_goal_id: string; unit_id: string | null; period: string; target_value: number | null; actual_value: number | null; numerator_value: number | null; denominator_value: number | null; created_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; area_goal_id: string; unit_id?: string | null; period: string; target_value?: number | null; actual_value?: number | null; numerator_value?: number | null; denominator_value?: number | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; area_goal_id?: string; unit_id?: string | null; period?: string; target_value?: number | null; actual_value?: number | null; numerator_value?: number | null; denominator_value?: number | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      pnr_categories: {
        Row: { id: string; tenant_id: string; name: string; sort: number; max_points: number | null; created_at: string }
        Insert: { id?: string; tenant_id: string; name: string; sort?: number; max_points?: number | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; sort?: number; max_points?: number | null; created_at?: string }
        Relationships: []
      }
      pnr_kpis: {
        Row: { id: string; tenant_id: string; category_id: string | null; sort: number; name: string; description: string | null; owner_id: string | null; unit: string; direction: Database["public"]["Enums"]["goal_direction"]; consolidation: Database["public"]["Enums"]["area_consolidation"]; max_points: number; target: number | null; partial_high: number | null; partial_low: number | null; points_high: number | null; points_low: number | null; created_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; category_id?: string | null; sort?: number; name: string; description?: string | null; owner_id?: string | null; unit?: string; direction?: Database["public"]["Enums"]["goal_direction"]; consolidation?: Database["public"]["Enums"]["area_consolidation"]; max_points?: number; target?: number | null; partial_high?: number | null; partial_low?: number | null; points_high?: number | null; points_low?: number | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; category_id?: string | null; sort?: number; name?: string; description?: string | null; owner_id?: string | null; unit?: string; direction?: Database["public"]["Enums"]["goal_direction"]; consolidation?: Database["public"]["Enums"]["area_consolidation"]; max_points?: number; target?: number | null; partial_high?: number | null; partial_low?: number | null; points_high?: number | null; points_low?: number | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      pnr_entries: {
        Row: { id: string; tenant_id: string; kpi_id: string; period: string; actual_value: number | null; numerator_value: number | null; denominator_value: number | null; created_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; kpi_id: string; period: string; actual_value?: number | null; numerator_value?: number | null; denominator_value?: number | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; kpi_id?: string; period?: string; actual_value?: number | null; numerator_value?: number | null; denominator_value?: number | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      feedback_competencies: {
        Row: { id: string; tenant_id: string; name: string; sort: number; active: boolean; created_at: string }
        Insert: { id?: string; tenant_id: string; name: string; sort?: number; active?: boolean; created_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; sort?: number; active?: boolean; created_at?: string }
        Relationships: []
      }
      feedbacks: {
        Row: { id: string; tenant_id: string; subject_user_id: string; author_id: string; feedback_date: string; type: Database["public"]["Enums"]["feedback_type"]; channel: Database["public"]["Enums"]["feedback_channel"] | null; title: string | null; situation: string | null; behavior: string | null; impact: string | null; next_steps: string | null; notes: string | null; visibility: Database["public"]["Enums"]["feedback_visibility"]; applied_at: string | null; acknowledged_at: string | null; subject_department_id: string | null; subject_position_id: string | null; created_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; subject_user_id: string; author_id: string; feedback_date: string; type: Database["public"]["Enums"]["feedback_type"]; channel?: Database["public"]["Enums"]["feedback_channel"] | null; title?: string | null; situation?: string | null; behavior?: string | null; impact?: string | null; next_steps?: string | null; notes?: string | null; visibility?: Database["public"]["Enums"]["feedback_visibility"]; applied_at?: string | null; acknowledged_at?: string | null; subject_department_id?: string | null; subject_position_id?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; subject_user_id?: string; author_id?: string; feedback_date?: string; type?: Database["public"]["Enums"]["feedback_type"]; channel?: Database["public"]["Enums"]["feedback_channel"] | null; title?: string | null; situation?: string | null; behavior?: string | null; impact?: string | null; next_steps?: string | null; notes?: string | null; visibility?: Database["public"]["Enums"]["feedback_visibility"]; applied_at?: string | null; acknowledged_at?: string | null; subject_department_id?: string | null; subject_position_id?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      feedback_sessions: {
        Row: { id: string; tenant_id: string; subject_user_id: string; author_id: string; session_date: string; period_start: string | null; period_end: string | null; title: string | null; highlights: string | null; development: string | null; action_plan: string | null; overall: string | null; visibility: Database["public"]["Enums"]["feedback_visibility"]; applied_at: string | null; acknowledged_at: string | null; subject_department_id: string | null; subject_position_id: string | null; created_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; subject_user_id: string; author_id: string; session_date: string; period_start?: string | null; period_end?: string | null; title?: string | null; highlights?: string | null; development?: string | null; action_plan?: string | null; overall?: string | null; visibility?: Database["public"]["Enums"]["feedback_visibility"]; applied_at?: string | null; acknowledged_at?: string | null; subject_department_id?: string | null; subject_position_id?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; subject_user_id?: string; author_id?: string; session_date?: string; period_start?: string | null; period_end?: string | null; title?: string | null; highlights?: string | null; development?: string | null; action_plan?: string | null; overall?: string | null; visibility?: Database["public"]["Enums"]["feedback_visibility"]; applied_at?: string | null; acknowledged_at?: string | null; subject_department_id?: string | null; subject_position_id?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      feedback_session_items: {
        Row: { session_id: string; feedback_id: string; tenant_id: string }
        Insert: { session_id: string; feedback_id: string; tenant_id: string }
        Update: { session_id?: string; feedback_id?: string; tenant_id?: string }
        Relationships: []
      }
      feedback_settings: {
        Row: { tenant_id: string; cadence_days: number; updated_at: string }
        Insert: { tenant_id: string; cadence_days?: number; updated_at?: string }
        Update: { tenant_id?: string; cadence_days?: number; updated_at?: string }
        Relationships: []
      }
      feedback_cadence_rules: {
        Row: { id: string; tenant_id: string; department_id: string; position_id: string; cadence_days: number; updated_at: string }
        Insert: { id?: string; tenant_id: string; department_id: string; position_id: string; cadence_days?: number; updated_at?: string }
        Update: { id?: string; tenant_id?: string; department_id?: string; position_id?: string; cadence_days?: number; updated_at?: string }
        Relationships: []
      }
      // Ações dos feedbacks (PDI, feedback pontual e sessão). Desde 08/12/2026:
      // `source_session_id` e `responsavel_id` (nulo = o colaborador).
      pdi_actions: {
        Row: { id: string; tenant_id: string; subject_user_id: string; created_by: string; source_feedback_id: string | null; source_session_id: string | null; responsavel_id: string | null; title: string; description: string | null; status: Database["public"]["Enums"]["pdi_action_status"]; due_date: string | null; completed_at: string | null; completed_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; subject_user_id: string; created_by: string; source_feedback_id?: string | null; source_session_id?: string | null; responsavel_id?: string | null; title: string; description?: string | null; status?: Database["public"]["Enums"]["pdi_action_status"]; due_date?: string | null; completed_at?: string | null; completed_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; subject_user_id?: string; created_by?: string; source_feedback_id?: string | null; source_session_id?: string | null; responsavel_id?: string | null; title?: string; description?: string | null; status?: Database["public"]["Enums"]["pdi_action_status"]; due_date?: string | null; completed_at?: string | null; completed_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      pdi_action_comments: {
        Row: { id: string; tenant_id: string; action_id: string; author_id: string; body: string; created_at: string }
        Insert: { id?: string; tenant_id: string; action_id: string; author_id: string; body: string; created_at?: string }
        Update: { id?: string; tenant_id?: string; action_id?: string; author_id?: string; body?: string; created_at?: string }
        Relationships: []
      }
      sustainability_kpis: {
        Row: { id: string; tenant_id: string; sort: number; name: string; owner_id: string | null; unit: string; direction: Database["public"]["Enums"]["goal_direction"]; consolidation: Database["public"]["Enums"]["area_consolidation"]; target: number | null; created_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; sort?: number; name: string; owner_id?: string | null; unit?: string; direction?: Database["public"]["Enums"]["goal_direction"]; consolidation?: Database["public"]["Enums"]["area_consolidation"]; target?: number | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; sort?: number; name?: string; owner_id?: string | null; unit?: string; direction?: Database["public"]["Enums"]["goal_direction"]; consolidation?: Database["public"]["Enums"]["area_consolidation"]; target?: number | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      sustainability_entries: {
        Row: { id: string; tenant_id: string; kpi_id: string; period: string; actual_value: number | null; numerator_value: number | null; denominator_value: number | null; created_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; kpi_id: string; period: string; actual_value?: number | null; numerator_value?: number | null; denominator_value?: number | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; kpi_id?: string; period?: string; actual_value?: number | null; numerator_value?: number | null; denominator_value?: number | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      checklists: {
        Row: { id: string; tenant_id: string; unit_id: string | null; name: string; description: string | null; department_id: string | null; subdepartment_id: string | null; visibility: Database["public"]["Enums"]["checklist_visibility"]; default_assignee_id: string | null; auto_open_tasks: boolean; created_by: string; active: boolean; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; unit_id?: string | null; name: string; description?: string | null; department_id?: string | null; subdepartment_id?: string | null; visibility?: Database["public"]["Enums"]["checklist_visibility"]; default_assignee_id?: string | null; auto_open_tasks?: boolean; created_by: string; active?: boolean; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; unit_id?: string | null; name?: string; description?: string | null; department_id?: string | null; subdepartment_id?: string | null; visibility?: Database["public"]["Enums"]["checklist_visibility"]; default_assignee_id?: string | null; auto_open_tasks?: boolean; created_by?: string; active?: boolean; created_at?: string; updated_at?: string }
        Relationships: []
      }
      checklist_tasks: {
        Row: { id: string; tenant_id: string; checklist_id: string; run_id: string; item_id: string; unit_id: string | null; title: string; description: string | null; assignee_id: string | null; status: Database["public"]["Enums"]["checklist_task_status"]; resolution: string | null; created_by: string; created_at: string; resolved_at: string | null }
        Insert: { id?: string; tenant_id: string; checklist_id: string; run_id: string; item_id: string; unit_id?: string | null; title: string; description?: string | null; assignee_id?: string | null; status?: Database["public"]["Enums"]["checklist_task_status"]; resolution?: string | null; created_by: string; created_at?: string; resolved_at?: string | null }
        Update: { id?: string; tenant_id?: string; checklist_id?: string; run_id?: string; item_id?: string; unit_id?: string | null; title?: string; description?: string | null; assignee_id?: string | null; status?: Database["public"]["Enums"]["checklist_task_status"]; resolution?: string | null; created_by?: string; created_at?: string; resolved_at?: string | null }
        Relationships: []
      }
      checklist_task_comments: {
        Row: { id: string; tenant_id: string; task_id: string; author_id: string; body: string; created_at: string }
        Insert: { id?: string; tenant_id: string; task_id: string; author_id: string; body: string; created_at?: string }
        Update: { id?: string; tenant_id?: string; task_id?: string; author_id?: string; body?: string; created_at?: string }
        Relationships: []
      }
      checklist_audiences: {
        Row: { id: string; tenant_id: string; checklist_id: string; kind: string; ref_id: string }
        Insert: { id?: string; tenant_id: string; checklist_id: string; kind: string; ref_id: string }
        Update: { id?: string; tenant_id?: string; checklist_id?: string; kind?: string; ref_id?: string }
        Relationships: []
      }
      checklist_items: {
        Row: { id: string; tenant_id: string; checklist_id: string; section: string | null; sort: number; label: string; help: string | null; type: Database["public"]["Enums"]["checklist_item_type"]; required: boolean; allow_photo: boolean; allow_na: boolean; require_note_on_nc: boolean; require_photo_on_nc: boolean; options: Json | null; created_at: string }
        Insert: { id?: string; tenant_id: string; checklist_id: string; section?: string | null; sort?: number; label: string; help?: string | null; type?: Database["public"]["Enums"]["checklist_item_type"]; required?: boolean; allow_photo?: boolean; allow_na?: boolean; require_note_on_nc?: boolean; require_photo_on_nc?: boolean; options?: Json | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; checklist_id?: string; section?: string | null; sort?: number; label?: string; help?: string | null; type?: Database["public"]["Enums"]["checklist_item_type"]; required?: boolean; allow_photo?: boolean; allow_na?: boolean; require_note_on_nc?: boolean; require_photo_on_nc?: boolean; options?: Json | null; created_at?: string }
        Relationships: []
      }
      checklist_schedules: {
        Row: { id: string; tenant_id: string; checklist_id: string; frequency: Database["public"]["Enums"]["checklist_frequency"]; fixed_date: string | null; weekday: number | null; day_of_month: number | null; run_time: string | null; active: boolean; created_by: string | null; created_at: string }
        Insert: { id?: string; tenant_id: string; checklist_id: string; frequency: Database["public"]["Enums"]["checklist_frequency"]; fixed_date?: string | null; weekday?: number | null; day_of_month?: number | null; run_time?: string | null; active?: boolean; created_by?: string | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; checklist_id?: string; frequency?: Database["public"]["Enums"]["checklist_frequency"]; fixed_date?: string | null; weekday?: number | null; day_of_month?: number | null; run_time?: string | null; active?: boolean; created_by?: string | null; created_at?: string }
        Relationships: []
      }
      checklist_schedule_targets: {
        Row: { id: string; tenant_id: string; schedule_id: string; kind: string; ref_id: string }
        Insert: { id?: string; tenant_id: string; schedule_id: string; kind: string; ref_id: string }
        Update: { id?: string; tenant_id?: string; schedule_id?: string; kind?: string; ref_id?: string }
        Relationships: []
      }
      checklist_runs: {
        Row: { id: string; tenant_id: string; checklist_id: string; schedule_id: string | null; unit_id: string | null; executor_id: string; period_key: string | null; status: Database["public"]["Enums"]["checklist_run_status"]; score: number | null; conform_count: number; nonconform_count: number; na_count: number; started_at: string; completed_at: string | null; created_at: string }
        Insert: { id?: string; tenant_id: string; checklist_id: string; schedule_id?: string | null; unit_id?: string | null; executor_id: string; period_key?: string | null; status?: Database["public"]["Enums"]["checklist_run_status"]; score?: number | null; conform_count?: number; nonconform_count?: number; na_count?: number; started_at?: string; completed_at?: string | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; checklist_id?: string; schedule_id?: string | null; unit_id?: string | null; executor_id?: string; period_key?: string | null; status?: Database["public"]["Enums"]["checklist_run_status"]; score?: number | null; conform_count?: number; nonconform_count?: number; na_count?: number; started_at?: string; completed_at?: string | null; created_at?: string }
        Relationships: []
      }
      checklist_run_answers: {
        Row: { id: string; tenant_id: string; run_id: string; item_id: string; value_conformidade: string | null; value_bool: boolean | null; value_text: string | null; value_number: number | null; value_option: string | null; note: string | null; created_at: string }
        Insert: { id?: string; tenant_id: string; run_id: string; item_id: string; value_conformidade?: string | null; value_bool?: boolean | null; value_text?: string | null; value_number?: number | null; value_option?: string | null; note?: string | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; run_id?: string; item_id?: string; value_conformidade?: string | null; value_bool?: boolean | null; value_text?: string | null; value_number?: number | null; value_option?: string | null; note?: string | null; created_at?: string }
        Relationships: []
      }
      checklist_answer_photos: {
        Row: { id: string; tenant_id: string; run_id: string; item_id: string; path: string; filename: string; size: number | null; content_type: string | null; uploaded_by: string | null; created_at: string }
        Insert: { id?: string; tenant_id: string; run_id: string; item_id: string; path: string; filename: string; size?: number | null; content_type?: string | null; uploaded_by?: string | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; run_id?: string; item_id?: string; path?: string; filename?: string; size?: number | null; content_type?: string | null; uploaded_by?: string | null; created_at?: string }
        Relationships: []
      }
      feedback_competency_links: {
        Row: { feedback_id: string; competency_id: string; tenant_id: string }
        Insert: { feedback_id: string; competency_id: string; tenant_id: string }
        Update: { feedback_id?: string; competency_id?: string; tenant_id?: string }
        Relationships: []
      }
      feedback_attachments: {
        Row: { id: string; tenant_id: string; feedback_id: string; path: string; filename: string; size: number | null; content_type: string | null; uploaded_by: string | null; created_at: string }
        Insert: { id?: string; tenant_id: string; feedback_id: string; path: string; filename: string; size?: number | null; content_type?: string | null; uploaded_by?: string | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; feedback_id?: string; path?: string; filename?: string; size?: number | null; content_type?: string | null; uploaded_by?: string | null; created_at?: string }
        Relationships: []
      }
      meeting_occurrences: {
        Row: { id: string; tenant_id: string; series_id: string; occurred_on: string; notes: string | null; decisions: string | null; transcript: string | null; registered_by: string | null; created_at: string; status: Database["public"]["Enums"]["meeting_occurrence_status"]; started_at: string | null; ended_at: string | null; duration_seconds: number | null; auto_finished: boolean; room_id: string | null; room_ids: string[]; registro_pendente: boolean; meeting_link: string | null; booking_meeting_id: string | null; draft: Json | null; deleted_at: string | null; registro_reaberto_por: string | null; registro_reaberto_em: string | null }
        Insert: { id?: string; tenant_id: string; series_id: string; occurred_on?: string; notes?: string | null; decisions?: string | null; transcript?: string | null; registered_by?: string | null; created_at?: string; status?: Database["public"]["Enums"]["meeting_occurrence_status"]; started_at?: string | null; ended_at?: string | null; duration_seconds?: number | null; auto_finished?: boolean; room_id?: string | null; room_ids?: string[]; registro_pendente?: boolean; meeting_link?: string | null; booking_meeting_id?: string | null; draft?: Json | null; deleted_at?: string | null; registro_reaberto_por?: string | null; registro_reaberto_em?: string | null }
        Update: { id?: string; tenant_id?: string; series_id?: string; occurred_on?: string; notes?: string | null; decisions?: string | null; transcript?: string | null; registered_by?: string | null; created_at?: string; status?: Database["public"]["Enums"]["meeting_occurrence_status"]; started_at?: string | null; ended_at?: string | null; duration_seconds?: number | null; auto_finished?: boolean; room_id?: string | null; room_ids?: string[]; registro_pendente?: boolean; meeting_link?: string | null; booking_meeting_id?: string | null; draft?: Json | null; deleted_at?: string | null; registro_reaberto_por?: string | null; registro_reaberto_em?: string | null }
        Relationships: [
          {
            foreignKeyName: "meeting_occurrences_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "meeting_series"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meeting_occurrences_registered_by_fkey"
            columns: ["registered_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meeting_occurrences_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meeting_occurrences_booking_meeting_id_fkey"
            columns: ["booking_meeting_id"]
            isOneToOne: false
            referencedRelation: "meetings"
            referencedColumns: ["id"]
          },
        ]
      }
      meeting_attendance: {
        Row: { occurrence_id: string; user_id: string; present: boolean }
        Insert: { occurrence_id: string; user_id: string; present?: boolean }
        Update: { occurrence_id?: string; user_id?: string; present?: boolean }
        Relationships: []
      }
      profiles: {
        // cpf, phone, birth_date, gender e email NÃO estão no Row de propósito: a
        // chave pública não tem mais privilégio de SELECT nessas colunas (o e-mail
        // saiu em 09/12/2026: 199 dos 315 ativos tinham e-mail pessoal). Quem pode
        // ler usa as RPCs meu_perfil_pessoal(), tenant_dados_pessoais() e
        // equipe_dados_pessoais(); o servidor, com service role, usa
        // `DatabaseServico` (fim deste arquivo), o único tipo com `email` no Row.
        // Este arquivo é mantido à mão, então ele descreve o PRIVILÉGIO, não só o
        // schema: assim um .select("cpf") ou .select("email") futuro com a sessão
        // quebra na compilação, em vez de virar erro 42501 em produção. Não
        // recoloque as colunas aqui.
        // Insert/Update seguem completos: descrevem o que a tabela aceita, e a
        // escrita só acontece pelas RPCs admin_*, que rodam como dono.
        Row: {
          avatar_url: string | null
          created_at: string
          full_name: string | null
          id: string
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          birth_date?: string | null
          cpf?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          gender?: Database["public"]["Enums"]["gender_type"] | null
          id: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          birth_date?: string | null
          cpf?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          gender?: Database["public"]["Enums"]["gender_type"] | null
          id?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      rooms: {
        Row: {
          capacity: number
          color: string
          created_at: string
          id: string
          is_active: boolean
          location: string | null
          name: string
          resources: string[]
          tenant_id: string
          /** unidade da sala (25/11/2026); nula nas antigas até o admin definir */
          unit_id: string | null
          updated_at: string
        }
        Insert: {
          capacity?: number
          color?: string
          created_at?: string
          id?: string
          is_active?: boolean
          location?: string | null
          name: string
          resources?: string[]
          tenant_id: string
          unit_id?: string | null
          updated_at?: string
        }
        Update: {
          capacity?: number
          color?: string
          created_at?: string
          id?: string
          is_active?: boolean
          location?: string | null
          name?: string
          resources?: string[]
          tenant_id?: string
          unit_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rooms_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rooms_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_secrets: {
        Row: {
          openai_api_key: string | null
          resend_api_key: string | null
          tenant_id: string
          updated_at: string
        }
        Insert: {
          openai_api_key?: string | null
          resend_api_key?: string | null
          tenant_id: string
          updated_at?: string
        }
        Update: {
          openai_api_key?: string | null
          resend_api_key?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenant_secrets_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenants: {
        Row: {
          created_at: string
          has_openai_key: boolean
          has_resend_key: boolean
          id: string
          name: string
          openai_model: string
          openai_transcribe_model: string
          slug: string
          status: Database["public"]["Enums"]["tenant_status"]
          ticket_sla_mode: string
          /** teto de upload de vídeo de treinamento, por empresa (padrão 100) */
          training_video_max_mb: number
          units_limit: number | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          has_openai_key?: boolean
          has_resend_key?: boolean
          id?: string
          name: string
          openai_model?: string
          openai_transcribe_model?: string
          slug: string
          status?: Database["public"]["Enums"]["tenant_status"]
          ticket_sla_mode?: string
          training_video_max_mb?: number
          units_limit?: number | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          has_openai_key?: boolean
          has_resend_key?: boolean
          id?: string
          name?: string
          openai_model?: string
          openai_transcribe_model?: string
          slug?: string
          status?: Database["public"]["Enums"]["tenant_status"]
          ticket_sla_mode?: string
          training_video_max_mb?: number
          units_limit?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      ticket_comments: {
        Row: {
          author_id: string | null
          author_label: string | null
          body: string
          created_at: string
          id: string
          ticket_id: string
        }
        Insert: {
          author_id?: string | null
          author_label?: string | null
          body: string
          created_at?: string
          id?: string
          ticket_id: string
        }
        Update: {
          author_id?: string | null
          author_label?: string | null
          body?: string
          created_at?: string
          id?: string
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ticket_comments_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      tickets: {
        Row: {
          approval_requested_at: string | null
          assignee_id: string | null
          avaliacao_lembrada_em: string | null
          avaliacao_pedida_em: string | null
          category: Database["public"]["Enums"]["ticket_category"]
          category_id: string | null
          code: string | null
          created_at: string
          created_by: string | null
          description: string | null
          due_date: string | null
          id: string
          legacy_assignee: string | null
          legacy_cc: string | null
          legacy_requester: string | null
          legacy_unit: string | null
          nps_comment: string | null
          nps_score: number | null
          origem_id: string | null
          priority: Database["public"]["Enums"]["priority_level"]
          rated_at: string | null
          requested_priority: Database["public"]["Enums"]["priority_level"] | null
          requester_id: string | null
          resolved_at: string | null
          sector_id: string | null
          status: Database["public"]["Enums"]["ticket_status"]
          tenant_id: string
          title: string
          unit_id: string | null
          updated_at: string
        }
        Insert: {
          approval_requested_at?: string | null
          assignee_id?: string | null
          avaliacao_lembrada_em?: string | null
          avaliacao_pedida_em?: string | null
          category?: Database["public"]["Enums"]["ticket_category"]
          category_id?: string | null
          code?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          legacy_assignee?: string | null
          legacy_cc?: string | null
          legacy_requester?: string | null
          legacy_unit?: string | null
          nps_comment?: string | null
          nps_score?: number | null
          origem_id?: string | null
          priority?: Database["public"]["Enums"]["priority_level"]
          rated_at?: string | null
          requested_priority?: Database["public"]["Enums"]["priority_level"] | null
          requester_id?: string | null
          resolved_at?: string | null
          sector_id?: string | null
          status?: Database["public"]["Enums"]["ticket_status"]
          tenant_id: string
          title: string
          unit_id?: string | null
          updated_at?: string
        }
        Update: {
          approval_requested_at?: string | null
          assignee_id?: string | null
          avaliacao_lembrada_em?: string | null
          avaliacao_pedida_em?: string | null
          category?: Database["public"]["Enums"]["ticket_category"]
          category_id?: string | null
          code?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          legacy_assignee?: string | null
          legacy_cc?: string | null
          legacy_requester?: string | null
          legacy_unit?: string | null
          nps_comment?: string | null
          nps_score?: number | null
          origem_id?: string | null
          priority?: Database["public"]["Enums"]["priority_level"]
          rated_at?: string | null
          requested_priority?: Database["public"]["Enums"]["priority_level"] | null
          requester_id?: string | null
          resolved_at?: string | null
          sector_id?: string | null
          status?: Database["public"]["Enums"]["ticket_status"]
          tenant_id?: string
          title?: string
          unit_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tickets_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_requester_id_fkey"
            columns: ["requester_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      // ---- Treinamentos ----
      // Curso, turma, matrícula e tentativa são entidades SEPARADAS (padrão de
      // LMS): curso com data e instrutor impediria duas ofertas do mesmo
      // conteúdo, e cada recertificação precisa de uma matrícula nova para o
      // histórico de 5 anos sobreviver.
      trainings: {
        Row: { id: string; tenant_id: string; name: string; description: string | null; code: string | null; workload_minutes: number; delivery: Database["public"]["Enums"]["training_delivery"]; validade_meses: number | null; antecipacao_dias: number; prazo_dias: number | null; active: boolean; deleted_at: string | null; created_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; name: string; description?: string | null; code?: string | null; workload_minutes?: number; delivery?: Database["public"]["Enums"]["training_delivery"]; validade_meses?: number | null; antecipacao_dias?: number; prazo_dias?: number | null; active?: boolean; deleted_at?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; description?: string | null; code?: string | null; workload_minutes?: number; delivery?: Database["public"]["Enums"]["training_delivery"]; validade_meses?: number | null; antecipacao_dias?: number; prazo_dias?: number | null; active?: boolean; deleted_at?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      // Onde o treinamento se aplica: unidade, setor, subsetor, pilar (e, quando
      // entrarem no formulário, bloco e item). `ref_id` é polimórfico, por isso
      // sem FK. Nenhuma linha de um `kind` significa TODOS daquele tipo.
      training_scopes: {
        Row: { id: string; tenant_id: string; training_id: string; kind: string; ref_id: string; created_at: string }
        Insert: { id?: string; tenant_id: string; training_id: string; kind: string; ref_id: string; created_at?: string }
        Update: { id?: string; tenant_id?: string; training_id?: string; kind?: string; ref_id?: string; created_at?: string }
        Relationships: []
      }
      // `unit_id` nulo = responde por todas as unidades do treinamento; com
      // unidade, responde só por ela. As duas formas convivem.
      // A TURMA é a oferta do curso (data, instrutor, local, vagas). Curso auto
      // instrucional não tem turma: por isso `session_id` da matrícula é nulo.
      // `released_at` é a liberação do instrutor: sem ela o participante não
      // inicia uma turma conduzida.
      training_sessions: {
        Row: { id: string; tenant_id: string; training_id: string; unit_id: string | null; code: number; name: string | null; starts_at: string; ends_at: string | null; mode: Database["public"]["Enums"]["training_session_mode"]; room_id: string | null; meeting_url: string | null; location: string | null; instructor_id: string | null; capacity: number | null; status: Database["public"]["Enums"]["training_session_status"]; released_at: string | null; released_by: string | null; notes: string | null; created_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; training_id: string; unit_id?: string | null; code?: number; name?: string | null; starts_at: string; ends_at?: string | null; mode?: Database["public"]["Enums"]["training_session_mode"]; room_id?: string | null; meeting_url?: string | null; location?: string | null; instructor_id?: string | null; capacity?: number | null; status?: Database["public"]["Enums"]["training_session_status"]; released_at?: string | null; released_by?: string | null; notes?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; training_id?: string; unit_id?: string | null; code?: number; name?: string | null; starts_at?: string; ends_at?: string | null; mode?: Database["public"]["Enums"]["training_session_mode"]; room_id?: string | null; meeting_url?: string | null; location?: string | null; instructor_id?: string | null; capacity?: number | null; status?: Database["public"]["Enums"]["training_session_status"]; released_at?: string | null; released_by?: string | null; notes?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      // presença ESTRUTURADA por participante, e não um PDF anexado: é o que
      // permite calcular aderência e responder "quem faltou" sem abrir arquivo
      training_session_attendance: {
        Row: { id: string; tenant_id: string; session_id: string; enrollment_id: string; status: Database["public"]["Enums"]["training_attendance_status"]; note: string | null; checked_by: string | null; checked_at: string }
        Insert: { id?: string; tenant_id: string; session_id: string; enrollment_id: string; status: Database["public"]["Enums"]["training_attendance_status"]; note?: string | null; checked_by?: string | null; checked_at?: string }
        Update: { id?: string; tenant_id?: string; session_id?: string; enrollment_id?: string; status?: Database["public"]["Enums"]["training_attendance_status"]; note?: string | null; checked_by?: string | null; checked_at?: string }
        Relationships: []
      }
      training_owners: {
        Row: { id: string; tenant_id: string; training_id: string; user_id: string; unit_id: string | null; created_at: string }
        Insert: { id?: string; tenant_id: string; training_id: string; user_id: string; unit_id?: string | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; training_id?: string; user_id?: string; unit_id?: string | null; created_at?: string }
        Relationships: []
      }
      // `ref_id` é polimórfico (aponta para 5 tabelas conforme o `kind`), por
      // isso não tem FK. Mesmo molde de checklist_audiences.
      training_assignment_rules: {
        Row: { id: string; tenant_id: string; training_id: string; kind: string; ref_id: string; mandatory: boolean; active: boolean; created_at: string }
        Insert: { id?: string; tenant_id: string; training_id: string; kind: string; ref_id: string; mandatory?: boolean; active?: boolean; created_at?: string }
        Update: { id?: string; tenant_id?: string; training_id?: string; kind?: string; ref_id?: string; mandatory?: boolean; active?: boolean; created_at?: string }
        Relationships: []
      }
      // os `snap_*` são o vínculo DA ÉPOCA da matrícula: relatório de ciclo
      // antigo não pode ser reescrito por uma transferência de hoje
      training_enrollments: {
        Row: { id: string; tenant_id: string; training_id: string; user_id: string; session_id: string | null; cycle_no: number; origin: Database["public"]["Enums"]["training_enrollment_origin"]; status: Database["public"]["Enums"]["training_enrollment_status"]; mandatory: boolean; due_at: string | null; started_at: string | null; completed_at: string | null; expires_at: string | null; score: number | null; exempted_by: string | null; exempted_reason: string | null; exempted_until: string | null; snap_position_id: string | null; snap_department_id: string | null; snap_subdepartment_id: string | null; snap_unit_id: string | null; applicable: boolean; extra_attempts: number; due_notified_at: string | null; path_id: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; training_id: string; user_id: string; session_id?: string | null; cycle_no?: number; origin?: Database["public"]["Enums"]["training_enrollment_origin"]; status?: Database["public"]["Enums"]["training_enrollment_status"]; mandatory?: boolean; due_at?: string | null; started_at?: string | null; completed_at?: string | null; expires_at?: string | null; score?: number | null; exempted_by?: string | null; exempted_reason?: string | null; exempted_until?: string | null; snap_position_id?: string | null; snap_department_id?: string | null; snap_subdepartment_id?: string | null; snap_unit_id?: string | null; applicable?: boolean; extra_attempts?: number; due_notified_at?: string | null; path_id?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; training_id?: string; user_id?: string; session_id?: string | null; cycle_no?: number; origin?: Database["public"]["Enums"]["training_enrollment_origin"]; status?: Database["public"]["Enums"]["training_enrollment_status"]; mandatory?: boolean; due_at?: string | null; started_at?: string | null; completed_at?: string | null; expires_at?: string | null; score?: number | null; exempted_by?: string | null; exempted_reason?: string | null; exempted_until?: string | null; snap_position_id?: string | null; snap_department_id?: string | null; snap_subdepartment_id?: string | null; snap_unit_id?: string | null; applicable?: boolean; extra_attempts?: number; due_notified_at?: string | null; path_id?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      training_materials: {
        Row: { id: string; tenant_id: string; training_id: string; sort: number; kind: Database["public"]["Enums"]["training_material_kind"]; title: string; storage_path: string | null; filename: string | null; size_bytes: number | null; content_type: string | null; external_url: string | null; body: string | null; duration_seconds: number | null; min_watch_pct: number; required: boolean; deleted_at: string | null; created_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; training_id: string; sort?: number; kind: Database["public"]["Enums"]["training_material_kind"]; title: string; storage_path?: string | null; filename?: string | null; size_bytes?: number | null; content_type?: string | null; external_url?: string | null; body?: string | null; duration_seconds?: number | null; min_watch_pct?: number; required?: boolean; deleted_at?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; training_id?: string; sort?: number; kind?: Database["public"]["Enums"]["training_material_kind"]; title?: string; storage_path?: string | null; filename?: string | null; size_bytes?: number | null; content_type?: string | null; external_url?: string | null; body?: string | null; duration_seconds?: number | null; min_watch_pct?: number; required?: boolean; deleted_at?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      // `watched_seconds` é tempo EFETIVO somado pelos heartbeats, e
      // `max_position_seconds` é o ponto mais distante já alcançado. Arrastar a
      // barra move o segundo e não o primeiro, e a conclusão olha o primeiro.
      training_material_progress: {
        Row: { id: string; tenant_id: string; enrollment_id: string; material_id: string; watched_seconds: number; max_position_seconds: number; pct: number; completed_at: string | null; last_heartbeat_at: string | null; created_at: string }
        Insert: { id?: string; tenant_id: string; enrollment_id: string; material_id: string; watched_seconds?: number; max_position_seconds?: number; pct?: number; completed_at?: string | null; last_heartbeat_at?: string | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; enrollment_id?: string; material_id?: string; watched_seconds?: number; max_position_seconds?: number; pct?: number; completed_at?: string | null; last_heartbeat_at?: string | null; created_at?: string }
        Relationships: []
      }
      // append-only: é o log de permanência que o Anexo II da NR-1 pede de EAD.
      // Sem policy de update nem de delete no banco, de propósito.
      training_watch_spans: {
        Row: { id: string; tenant_id: string; enrollment_id: string; material_id: string; started_at: string; ended_at: string; from_seconds: number; to_seconds: number }
        Insert: { id?: string; tenant_id: string; enrollment_id: string; material_id: string; started_at?: string; ended_at?: string; from_seconds?: number; to_seconds?: number }
        Update: never
        Relationships: []
      }
      // Trilha: programa que encadeia cursos DO CATÁLOGO em ordem. Os passos
      // apontam para `trainings`, então a matrícula continua sendo de um curso
      // e todo o resto do módulo funciona sem saber que trilha existe.
      training_paths: {
        Row: { id: string; tenant_id: string; name: string; description: string | null; prazo_dias: number | null; active: boolean; deleted_at: string | null; created_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; name: string; description?: string | null; prazo_dias?: number | null; active?: boolean; deleted_at?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; description?: string | null; prazo_dias?: number | null; active?: boolean; deleted_at?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      training_path_steps: {
        Row: { id: string; tenant_id: string; path_id: string; training_id: string; sort: number; required: boolean; created_at: string }
        Insert: { id?: string; tenant_id: string; path_id: string; training_id: string; sort?: number; required?: boolean; created_at?: string }
        Update: { id?: string; tenant_id?: string; path_id?: string; training_id?: string; sort?: number; required?: boolean; created_at?: string }
        Relationships: []
      }
      // `ref_id` é polimórfico (5 tabelas conforme o `kind`), mesmo molde de
      // `training_assignment_rules`, e por isso sem FK
      training_path_rules: {
        Row: { id: string; tenant_id: string; path_id: string; kind: string; ref_id: string; mandatory: boolean; active: boolean; created_at: string }
        Insert: { id?: string; tenant_id: string; path_id: string; kind: string; ref_id: string; mandatory?: boolean; active?: boolean; created_at?: string }
        Update: { id?: string; tenant_id?: string; path_id?: string; kind?: string; ref_id?: string; mandatory?: boolean; active?: boolean; created_at?: string }
        Relationships: []
      }
      training_exams: {
        Row: { id: string; tenant_id: string; training_id: string; title: string; instructions: string | null; passing_score: number; max_attempts: number | null; time_limit_minutes: number | null; min_minutes: number; shuffle_questions: boolean; shuffle_options: boolean; show_result_detail: boolean; starts_after_content: boolean; active: boolean; deleted_at: string | null; created_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; training_id: string; title?: string; instructions?: string | null; passing_score?: number; max_attempts?: number | null; time_limit_minutes?: number | null; min_minutes?: number; shuffle_questions?: boolean; shuffle_options?: boolean; show_result_detail?: boolean; starts_after_content?: boolean; active?: boolean; deleted_at?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; training_id?: string; title?: string; instructions?: string | null; passing_score?: number; max_attempts?: number | null; time_limit_minutes?: number | null; min_minutes?: number; shuffle_questions?: boolean; shuffle_options?: boolean; show_result_detail?: boolean; starts_after_content?: boolean; active?: boolean; deleted_at?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      // `correct` é o gabarito VIVO: a RLS só deixa quem gere o treinamento ler
      // esta tabela. Quem responde vê o snapshot da tentativa, sem gabarito.
      training_exam_questions: {
        Row: { id: string; tenant_id: string; exam_id: string; sort: number; kind: Database["public"]["Enums"]["training_question_kind"]; statement: string; options: Json; correct: Json | null; weight: number; deleted_at: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; exam_id: string; sort?: number; kind: Database["public"]["Enums"]["training_question_kind"]; statement: string; options?: Json; correct?: Json | null; weight?: number; deleted_at?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; exam_id?: string; sort?: number; kind?: Database["public"]["Enums"]["training_question_kind"]; statement?: string; options?: Json; correct?: Json | null; weight?: number; deleted_at?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      /**
       * `answer_key` está fora do Row DE PROPÓSITO, como `cpf` em `profiles`.
       * A coluna é revogada de `authenticated` no banco, então um
       * `.select("answer_key")` viraria 42501 em produção; deixando-a fora do
       * tipo, ele quebra na compilação. Não recoloque.
       *
       * Sem Insert nem Update: tentativa só nasce e muda por RPC.
       */
      training_exam_attempts: {
        Row: { id: string; tenant_id: string; exam_id: string; enrollment_id: string; user_id: string; attempt_no: number; status: Database["public"]["Enums"]["training_attempt_status"]; questions_snapshot: Json; started_at: string; deadline_at: string | null; submitted_at: string | null; graded_at: string | null; score: number | null; passed: boolean | null; created_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      training_exam_answers: {
        Row: { id: string; tenant_id: string; attempt_id: string; question_id: string; answer: Json | null; correct: boolean | null; score: number | null; feedback: string | null; graded_by: string | null; graded_at: string | null; answered_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      // retrato do que valia na conclusão: renomear o curso amanhã não reescreve
      // o certificado emitido hoje
      training_certificates: {
        Row: { id: string; tenant_id: string; enrollment_id: string; code: string; user_name: string; training_name: string; workload_minutes: number; content_summary: string | null; instructor_name: string | null; completed_at: string; expires_at: string | null; score: number | null; created_at: string; deleted_at: string | null }
        Insert: { id?: string; tenant_id: string; enrollment_id: string; code: string; user_name: string; training_name: string; workload_minutes: number; content_summary?: string | null; instructor_name?: string | null; completed_at: string; expires_at?: string | null; score?: number | null; created_at?: string; deleted_at?: string | null }
        Update: never
        Relationships: []
      }
      // ---- segurança do trabalho ----
      // Os catálogos do relato. A NATUREZA do tipo é o que a pirâmide conta;
      // o nome é do cliente. `image_path` é a figura que o admin sobe em
      // Configurações (bucket público `seg-icones`), sempre opcional.
      seg_tipos_relato: {
        Row: { id: string; tenant_id: string; name: string; natureza: Database["public"]["Enums"]["seg_relato_natureza"]; description: string | null; image_path: string | null; active: boolean; sort: number; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; name: string; natureza?: Database["public"]["Enums"]["seg_relato_natureza"]; description?: string | null; image_path?: string | null; active?: boolean; sort?: number; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; natureza?: Database["public"]["Enums"]["seg_relato_natureza"]; description?: string | null; image_path?: string | null; active?: boolean; sort?: number; created_at?: string; updated_at?: string }
        Relationships: []
      }
      seg_locais: {
        Row: { id: string; tenant_id: string; name: string; description: string | null; image_path: string | null; active: boolean; sort: number; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; name: string; description?: string | null; image_path?: string | null; active?: boolean; sort?: number; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; description?: string | null; image_path?: string | null; active?: boolean; sort?: number; created_at?: string; updated_at?: string }
        Relationships: []
      }
      // `local_id` nulo = área que vale para qualquer local (a cascata do
      // formulário sempre a mostra).
      seg_areas: {
        Row: { id: string; tenant_id: string; local_id: string | null; name: string; description: string | null; image_path: string | null; active: boolean; sort: number; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; local_id?: string | null; name: string; description?: string | null; image_path?: string | null; active?: boolean; sort?: number; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; local_id?: string | null; name?: string; description?: string | null; image_path?: string | null; active?: boolean; sort?: number; created_at?: string; updated_at?: string }
        Relationships: []
      }
      // O "por que" do relato, escolhido na TRIAGEM (o relator viu o fato;
      // dizer a causa é análise). O acidente aponta para o mesmo catálogo, e é
      // isso que permite ver a mesma causa gerando desvio hoje e acidente
      // amanhã.
      seg_causas: {
        Row: { id: string; tenant_id: string; name: string; description: string | null; active: boolean; sort: number; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; name: string; description?: string | null; active?: boolean; sort?: number; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; description?: string | null; active?: boolean; sort?: number; created_at?: string; updated_at?: string }
        Relationships: []
      }
      // O "o quê" padronizado do relato. Descrição livre não empilha em
      // gráfico (cinco pessoas escrevem o mesmo problema de cinco jeitos);
      // o rótulo, sim.
      seg_ocorrencias: {
        Row: { id: string; tenant_id: string; name: string; description: string | null; image_path: string | null; active: boolean; sort: number; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; name: string; description?: string | null; image_path?: string | null; active?: boolean; sort?: number; created_at?: string; updated_at?: string }
        Update: { id?: string; tenant_id?: string; name?: string; description?: string | null; image_path?: string | null; active?: boolean; sort?: number; created_at?: string; updated_at?: string }
        Relationships: []
      }
      // Ligações do formulário em cascata. A regra que as torna práticas:
      // SEM VÍNCULO = VALE PARA TODOS. Só se amarra o que precisa de recorte.
      seg_ocorrencia_tipos: {
        Row: { tenant_id: string; ocorrencia_id: string; tipo_id: string }
        Insert: { tenant_id: string; ocorrencia_id: string; tipo_id: string }
        Update: never
        Relationships: []
      }
      seg_ocorrencia_locais: {
        Row: { tenant_id: string; ocorrencia_id: string; local_id: string }
        Insert: { tenant_id: string; ocorrencia_id: string; local_id: string }
        Update: never
        Relationships: []
      }
      seg_ocorrencia_areas: {
        Row: { tenant_id: string; ocorrencia_id: string; area_id: string }
        Insert: { tenant_id: string; ocorrencia_id: string; area_id: string }
        Update: never
        Relationships: []
      }
      seg_local_tipos: {
        Row: { tenant_id: string; local_id: string; tipo_id: string }
        Insert: { tenant_id: string; local_id: string; tipo_id: string }
        Update: never
        Relationships: []
      }
      seg_area_tipos: {
        Row: { tenant_id: string; area_id: string; tipo_id: string }
        Insert: { tenant_id: string; area_id: string; tipo_id: string }
        Update: never
        Relationships: []
      }
      // Quem tria relato e cadastra acidente. Não é papel do sistema: o técnico
      // de segurança costuma ser um `member` comum.
      // Catálogos da blitz de trajeto. As perguntas mudam com o tempo por
      // decisão da empresa, então são cadastro; a resposta carimba o texto.
      seg_blitz_meios: {
        Row: { id: string; tenant_id: string; name: string; image_path: string | null; tem_veiculo: boolean; active: boolean; sort: number; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; name: string; image_path?: string | null; tem_veiculo?: boolean; active?: boolean; sort?: number }
        Update: { name?: string; image_path?: string | null; tem_veiculo?: boolean; active?: boolean; sort?: number }
        Relationships: []
      }
      seg_blitz_perguntas: {
        Row: { id: string; tenant_id: string; name: string; active: boolean; sort: number; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; name: string; active?: boolean; sort?: number }
        Update: { name?: string; active?: boolean; sort?: number }
        Relationships: []
      }
      // ligação da cascata: SEM VÍNCULO = VALE PARA TODOS os meios
      seg_blitz_pergunta_meios: {
        Row: { tenant_id: string; pergunta_id: string; meio_id: string }
        Insert: { tenant_id: string; pergunta_id: string; meio_id: string }
        Update: never
        Relationships: []
      }
      seg_blitz_motivos: {
        Row: { id: string; tenant_id: string; name: string; active: boolean; sort: number; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; name: string; active?: boolean; sort?: number }
        Update: { name?: string; active?: boolean; sort?: number }
        Relationships: []
      }
      // O cadastro se alimenta pela blitz (upsert por placa) e Configurações
      // corrige. Placa normalizada por trigger: maiúscula, sem separador.
      seg_veiculos: {
        Row: { id: string; tenant_id: string; user_id: string; meio_id: string | null; placa: string; tipo_descricao: string | null; propriedade: Database["public"]["Enums"]["seg_veiculo_propriedade"]; cor: string | null; active: boolean; created_at: string; updated_at: string }
        Insert: { id?: string; tenant_id: string; user_id: string; meio_id?: string | null; placa: string; tipo_descricao?: string | null; propriedade?: Database["public"]["Enums"]["seg_veiculo_propriedade"]; cor?: string | null; active?: boolean }
        Update: { meio_id?: string | null; placa?: string; tipo_descricao?: string | null; propriedade?: Database["public"]["Enums"]["seg_veiculo_propriedade"]; cor?: string | null; active?: boolean }
        Relationships: []
      }
      // A blitz de um colaborador. Escrita só pela RPC seg_criar_blitz
      // (conforme é carimbado lá: liberado E nenhuma resposta 'nao'; educativa
      // também: a primeira blitz da vida de quem entrou depois da data do
      // parâmetro, fora de toda a conta).
      seg_blitz_avaliacoes: {
        Row: { id: string; tenant_id: string; unit_id: string | null; occurred_on: string; user_id: string; snap_full_name: string | null; snap_department_id: string | null; snap_department_name: string | null; snap_position_name: string | null; snap_manager_id: string | null; snap_manager_name: string | null; snap_unit_id: string | null; snap_unit_name: string | null; meio_id: string; veiculo_id: string | null; placa: string | null; veiculo_tipo: string | null; propriedade: Database["public"]["Enums"]["seg_veiculo_propriedade"] | null; cor: string | null; liberado: boolean; motivo_bloqueio_id: string | null; observacao: string | null; conforme: boolean; educativa: boolean; created_by: string; created_at: string; client_id: string | null; registrada_em: string; editada_em: string | null; editada_por: string | null }
        Insert: never
        Update: never
        Relationships: []
      }
      // a resposta carimba o texto da pergunta da época
      seg_blitz_respostas: {
        Row: { id: string; avaliacao_id: string; tenant_id: string; pergunta_id: string | null; snap_pergunta: string; resposta: Database["public"]["Enums"]["seg_blitz_resposta"] }
        Insert: never
        Update: never
        Relationships: []
      }
      // Alerta automático da blitz não conforme + a tratativa do gestor.
      // Escrita só por RPC; o gestor lê o próprio, a segurança lê todos.
      // Público da blitz: funções que entram por outro portão e exceções por
      // pessoa (participa true inclui, false exclui). Escrita: owner/admin.
      seg_blitz_publico_funcoes: {
        Row: { id: string; tenant_id: string; position_id: string; created_by: string | null; created_at: string }
        Insert: { id?: string; tenant_id: string; position_id: string; created_by?: string | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; position_id?: string; created_by?: string | null; created_at?: string }
        Relationships: []
      }
      seg_blitz_publico_pessoas: {
        Row: { id: string; tenant_id: string; user_id: string; participa: boolean; created_by: string | null; created_at: string }
        Insert: { id?: string; tenant_id: string; user_id: string; participa: boolean; created_by?: string | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; user_id?: string; participa?: boolean; created_by?: string | null; created_at?: string }
        Relationships: []
      }
      seg_blitz_alertas: {
        Row: { id: string; tenant_id: string; avaliacao_id: string; gestor_id: string; tipo: "ocorrencia" | "recorrencia"; enviado_em: string; tratativa_em: string | null; tratativa_resumo: string | null; tratativa_acordo: string | null; registrada_em: string | null }
        Insert: never
        Update: never
        Relationships: []
      }
      // Cada correção da blitz (seg_editar_blitz): quem, quando, o motivo e a
      // blitz inteira antes e depois, respostas inclusive. Leitura de quem vê a blitz.
      seg_blitz_edicoes: {
        Row: { id: string; tenant_id: string; avaliacao_id: string; editado_por: string | null; editado_em: string; motivo: string; antes: Json; depois: Json }
        Insert: never
        Update: never
        Relationships: []
      }
      // as blitz que cada tratativa cobre (uma na ocorrência, N na recorrência);
      // escrita só por RPC, leitura de quem vê a tratativa
      seg_blitz_alerta_avaliacoes: {
        Row: { alerta_id: string; avaliacao_id: string; tenant_id: string }
        Insert: never
        Update: never
        Relationships: []
      }
      seg_equipe: {
        Row: { id: string; tenant_id: string; user_id: string; created_by: string | null; created_at: string }
        Insert: { id?: string; tenant_id: string; user_id: string; created_by?: string | null; created_at?: string }
        Update: { id?: string; tenant_id?: string; user_id?: string; created_by?: string | null; created_at?: string }
        Relationships: []
      }
      // O alerta ao gestor e a conversa que ele teve. A linha aponta para o
      // relato, mas NÃO carrega o relator, e o gestor continua sem alcançar a
      // linha do relato: o que ele lê do fato vem de `seg_meus_alertas`.
      // Escrita só por RPC (não há policy de update).
      seg_alertas: {
        Row: { id: string; tenant_id: string; relato_id: string; gestor_id: string; envolvido_id: string | null; envolvido_nome: string | null; enviado_por: string | null; enviado_em: string; abordagem_em: string | null; abordagem_resumo: string | null; abordagem_acordo: string | null; registrada_em: string | null }
        Insert: never
        Update: never
        Relationships: []
      }
      // O foco da área: a causa dominante virando orientação com prazo. É a
      // única tabela do módulo que a empresa inteira lê, porque ela contém
      // orientação, não fato. Escrita só pela equipe de segurança, e o banco
      // recusa dois focos sobrepostos na mesma área.
      seg_focos: {
        Row: { id: string; tenant_id: string; area_id: string; causa_id: string | null; titulo: string; orientacao: string | null; inicio: string; fim: string; created_by: string | null; created_at: string; updated_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      // O relato. `created_by` é o RELATOR: a linha só é visível para ele
      // mesmo, para a equipe de segurança e para owner/admin. Gestor e
      // relatado não alcançam a linha, que é o único jeito de o anonimato
      // valer também contra o PostgREST.
      // Insert é `never`: abrir relato é pela RPC `seg_criar_relato`, que
      // grava relato e envolvidos na mesma transação e avisa a equipe.
      seg_relatos: {
        Row: { id: string; tenant_id: string; unit_id: string | null; occurred_on: string; tipo_id: string; snap_natureza: Database["public"]["Enums"]["seg_relato_natureza"]; local_id: string | null; area_id: string | null; ocorrencia_id: string | null; causa_id: string | null; descricao: string; status: Database["public"]["Enums"]["seg_relato_status"]; triado_por: string | null; triado_em: string | null; nota_triagem: string | null; duplicado_de: string | null; created_by: string; created_at: string; updated_at: string }
        Insert: never
        Update: { status?: Database["public"]["Enums"]["seg_relato_status"]; triado_por?: string | null; triado_em?: string | null; nota_triagem?: string | null; duplicado_de?: string | null; causa_id?: string | null; ocorrencia_id?: string | null }
        Relationships: []
      }
      // O acidente de trabalho. A linha carrega CID, que é dado de saúde, e
      // por isso o alcance é só da equipe de segurança e da administração,
      // nem a própria pessoa acidentada lê por aqui (precedente:
      // `absenteismo_atestados`). Os `snap_*` são carimbados por trigger.
      // 08/12/2026: classe incidente_grave e os campos da notificação (potencial de SIF, veículo, hospital)
      seg_acidentes: {
        Row: { id: string; tenant_id: string; unit_id: string | null; occurred_on: string; occurred_at: string | null; turno: string | null; classe: Database["public"]["Enums"]["seg_acidente_class"]; tipo: Database["public"]["Enums"]["seg_acidente_tipo"]; status: Database["public"]["Enums"]["seg_acidente_status"]; user_id: string; snap_full_name: string | null; snap_employee_code: string | null; snap_department_id: string | null; snap_department_name: string | null; snap_subdepartment_id: string | null; snap_subdepartment_name: string | null; snap_position_id: string | null; snap_position_name: string | null; snap_manager_id: string | null; snap_manager_name: string | null; snap_unit_id: string | null; snap_unit_name: string | null; local_id: string | null; area_id: string | null; descricao: string; testemunhas: string | null; parte_corpo: string | null; agente_causador: string | null; natureza_lesao: string | null; analise_causa: string | null; causa_id: string | null; cat_numero: string | null; cat_emitida_em: string | null; cid_code: string | null; cid_descricao: string | null; dias_afastamento: number | null; afastamento_de: string | null; retorno_em: string | null; encerrado_por: string | null; encerrado_em: string | null; houve_perdas: boolean; perdas_descricao: string | null; perdas_valor: number | null; motivo_exclusao: string | null; created_by: string; created_at: string; updated_at: string; potencial_sif: "risco_de_vida" | "fatalidade" | null; com_veiculo: boolean; veiculo: string | null; direcao_defensiva: boolean | null; encaminhado_hospital: boolean | null; }
        Insert: { id?: string; tenant_id: string; unit_id?: string | null; occurred_on: string; occurred_at?: string | null; turno?: string | null; classe: Database["public"]["Enums"]["seg_acidente_class"]; tipo?: Database["public"]["Enums"]["seg_acidente_tipo"]; user_id: string; local_id?: string | null; area_id?: string | null; descricao: string; testemunhas?: string | null; parte_corpo?: string | null; agente_causador?: string | null; natureza_lesao?: string | null; analise_causa?: string | null; causa_id?: string | null; cat_numero?: string | null; cat_emitida_em?: string | null; cid_code?: string | null; cid_descricao?: string | null; dias_afastamento?: number | null; afastamento_de?: string | null; retorno_em?: string | null; houve_perdas?: boolean; perdas_descricao?: string | null; perdas_valor?: number | null; created_by?: string; potencial_sif?: "risco_de_vida" | "fatalidade" | null; com_veiculo?: boolean; veiculo?: string | null; direcao_defensiva?: boolean | null; encaminhado_hospital?: boolean | null; }
        Update: { unit_id?: string | null; occurred_on?: string; occurred_at?: string | null; turno?: string | null; classe?: Database["public"]["Enums"]["seg_acidente_class"]; tipo?: Database["public"]["Enums"]["seg_acidente_tipo"]; local_id?: string | null; area_id?: string | null; descricao?: string; testemunhas?: string | null; parte_corpo?: string | null; agente_causador?: string | null; natureza_lesao?: string | null; analise_causa?: string | null; causa_id?: string | null; cat_numero?: string | null; cat_emitida_em?: string | null; cid_code?: string | null; cid_descricao?: string | null; dias_afastamento?: number | null; afastamento_de?: string | null; retorno_em?: string | null; houve_perdas?: boolean; perdas_descricao?: string | null; perdas_valor?: number | null; potencial_sif?: "risco_de_vida" | "fatalidade" | null; com_veiculo?: boolean; veiculo?: string | null; direcao_defensiva?: boolean | null; encaminhado_hospital?: boolean | null; }
        Relationships: []
      }
      seg_acidente_anexos: {
        Row: { id: string; acidente_id: string; tenant_id: string; path: string; filename: string; size: number | null; content_type: string | null; uploaded_by: string | null; created_at: string }
        Insert: { id?: string; acidente_id: string; tenant_id: string; path: string; filename: string; size?: number | null; content_type?: string | null; uploaded_by?: string | null; created_at?: string }
        Update: never
        Relationships: []
      }
      // Configuração do módulo. Hoje guarda só o item do Programa de
      // Excelência ao qual as ações de relato são amarradas (o "1.2 Relatos de
      // Incidentes, Atos e Condições Inseguras" do pilar Segurança), que é
      // catálogo de cada empresa e por isso não pode morar no código.
      // Também as regras da blitz (LUIZ, 18/11/2026): a primeira blitz educativa
      // de quem entrou a partir de uma data, e a tratativa a cada ocorrência ou
      // por recorrência (N não conformes em D dias; bloqueio pode abrir na hora).
      seg_settings: {
        Row: { id: string; tenant_id: string; relato_item_id: string | null; acidente_item_id: string | null; updated_at: string; blitz_educativa_ativa: boolean; blitz_educativa_desde: string; blitz_tratativa_modo: "ocorrencia" | "recorrencia"; blitz_recorrencia_qtd: number; blitz_recorrencia_dias: number; blitz_bloqueio_imediato: boolean }
        Insert: { id?: string; tenant_id: string; relato_item_id?: string | null; acidente_item_id?: string | null; updated_at?: string; blitz_educativa_ativa?: boolean; blitz_educativa_desde?: string; blitz_tratativa_modo?: "ocorrencia" | "recorrencia"; blitz_recorrencia_qtd?: number; blitz_recorrencia_dias?: number; blitz_bloqueio_imediato?: boolean }
        Update: { relato_item_id?: string | null; acidente_item_id?: string | null; updated_at?: string; blitz_educativa_ativa?: boolean; blitz_educativa_desde?: string; blitz_tratativa_modo?: "ocorrencia" | "recorrencia"; blitz_recorrencia_qtd?: number; blitz_recorrencia_dias?: number; blitz_bloqueio_imediato?: boolean }
        Relationships: []
      }
      // Liga o relato à ação de tratamento. Tabela própria de propósito: uma
      // coluna em `actions` obrigaria a remendar a `create_action`, que é
      // mantida por replace() sobre pg_get_functiondef.
      // O vínculo do acidente com a ação de tratamento. A ação vive em
      // /acoes; aqui fica só o ponteiro. Concluí-la NÃO encerra o acidente.
      seg_acidente_acoes: {
        Row: { id: string; acidente_id: string; action_id: string; tenant_id: string; created_by: string | null; created_at: string }
        Insert: { id?: string; acidente_id: string; action_id: string; tenant_id: string; created_by?: string | null; created_at?: string }
        Update: never
        Relationships: []
      }
      seg_relato_acoes: {
        Row: { id: string; relato_id: string; action_id: string; tenant_id: string; created_by: string | null; created_at: string }
        Insert: { id?: string; relato_id: string; action_id: string; tenant_id: string; created_by?: string | null; created_at?: string }
        Update: never
        Relationships: []
      }
      // O vínculo da época de cada envolvido, carimbado por trigger no insert.
      seg_relato_envolvidos: {
        Row: { id: string; relato_id: string; tenant_id: string; user_id: string; snap_full_name: string | null; snap_employee_code: string | null; snap_department_id: string | null; snap_department_name: string | null; snap_subdepartment_id: string | null; snap_subdepartment_name: string | null; snap_position_id: string | null; snap_position_name: string | null; snap_manager_id: string | null; snap_manager_name: string | null; snap_unit_id: string | null; snap_unit_name: string | null; created_at: string }
        Insert: { id?: string; relato_id: string; tenant_id: string; user_id: string; created_at?: string }
        Update: never
        Relationships: []
      }
      // Rede social do Início (07/12/2026). Só leitura: escreve-se pelas RPCs feed_*.
      feed_posts: {
        Row: { id: string; tenant_id: string; autor_id: string; tipo: string; texto: string; fixado: boolean; fixado_em: string | null; editado_em: string | null; excluido_em: string | null; excluido_por: string | null; created_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      // Calendário da empresa (10/12/2026): só leitura; escreve-se por
      // calendario_salvar / calendario_excluir, e a tela lê por calendario_periodo
      calendario_eventos: {
        Row: { id: string; tenant_id: string; titulo: string; categoria: string; descricao: string | null; local: string | null; inicio: string; fim: string; hora_inicio: string | null; hora_fim: string | null; unidades: string[]; anual: boolean; avisar_vespera: boolean; responsavel_id: string | null; created_by: string | null; created_at: string; updated_at: string; updated_by: string | null; label: string }
        Insert: never
        Update: never
        Relationships: []
      }
      // Sindicatos (09/12/2026): catálogo criado pela importação do Domínio. O app
      // só lê e troca a regra de início das férias (owner/admin/DP, pela RLS).
      sindicatos: {
        Row: { id: string; tenant_id: string; codigo: string | null; name: string; ferias_inicio: "clt" | "convencao"; created_at: string; updated_at: string; updated_by: string | null }
        Insert: never
        Update: { ferias_inicio?: "clt" | "convencao" }
        Relationships: []
      }
      // Entrevista de absenteísmo (09/12/2026): sem grant; o servidor lê com o cliente de serviço
      absenteismo_config: {
        Row: { tenant_id: string; entrevista_link: string | null; entrevista_desde: string | null; updated_at: string; updated_by: string | null }
        Insert: never
        Update: never
        Relationships: []
      }
      feed_regras_aceite: {
        Row: { tenant_id: string; user_id: string; versao: number; aceito_em: string }
        Insert: never
        Update: never
        Relationships: []
      }
      // Comunicados (04/12/2026). Só leitura: escreve-se por comunicado_salvar /
      // comunicado_enviar / comunicado_retirar / comunicado_apagar / comunicado_marcar_visto.
      // A RLS mostra a quem gere (proprietário e adm) todos da empresa e, a quem
      // recebeu, os enviados e não retirados.
      comunicados: {
        // banner_ate / banner_some_visto (08/12/2026): prazo do banner no Feed e se ele some de quem já abriu
        Row: { id: string; tenant_id: string; titulo: string; texto: string; banner_path: string | null; banner_ate: string | null; banner_some_visto: boolean; botao_rotulo: string | null; botao_destino: string | null; destaque: boolean; por_email: boolean; publico_todos: boolean; publico_niveis: string[]; publico_cargos: string[]; publico_pessoas: string[]; unidades: string[]; status: string; enviado_em: string | null; enviado_por: string | null; editado_em: string | null; retirado_em: string | null; retirado_por: string | null; created_by: string | null; created_at: string; updated_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      comunicado_destinatarios: {
        Row: { comunicado_id: string; user_id: string; tenant_id: string; visto_em: string | null; email_em: string | null }
        Insert: never
        Update: never
        Relationships: [{ foreignKeyName: "comunicado_destinatarios_user_id_fkey"; columns: ["user_id"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] }, { foreignKeyName: "comunicado_destinatarios_comunicado_id_fkey"; columns: ["comunicado_id"]; isOneToOne: false; referencedRelation: "comunicados"; referencedColumns: ["id"] }]
      }
      // Tamanhos de uniforme e EPI (04/12/2026). Só leitura para a chave pública:
      // grava-se por tamanhos_salvar / tamanho_peca_salvar / tamanho_pecas_ordenar.
      // A RLS abre o catálogo da empresa e só os tamanhos e o histórico da própria
      // pessoa; a relação de todos é lida pelo servidor depois de decidir o alcance.
      tamanho_pecas: {
        Row: { id: string; tenant_id: string; nome: string; opcoes: string[]; ordem: number; ativo: boolean; created_at: string; updated_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      colaborador_tamanhos: {
        Row: { tenant_id: string; user_id: string; peca_id: string; tamanho: string; atualizado_em: string; atualizado_por: string | null }
        Insert: never
        Update: never
        Relationships: []
      }
      colaborador_tamanhos_historico: {
        Row: { id: string; tenant_id: string; user_id: string; peca_id: string | null; peca_nome: string; de: string | null; para: string | null; alterado_em: string; alterado_por: string | null }
        Insert: never
        Update: never
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_create_user: {
        Args: {
          p_email: string
          p_password: string
          p_full_name: string
          p_role: Database["public"]["Enums"]["member_role"]
        }
        Returns: string
      }
      admin_delete_user: { Args: { p_user: string }; Returns: undefined }
      admin_set_password: {
        Args: { p_user: string; p_password: string }
        Returns: undefined
      }
      my_active_tenant: { Args: Record<PropertyKey, never>; Returns: string }
      agenda_transferir: { Args: { p_agenda: string; p_novo: string; p_data: string }; Returns: undefined }
      // grava as tarefas com vigência: a edição vale de p_desde em diante (13/11/2026)
      agenda_salvar_tarefas: { Args: { p_agenda: string; p_tarefas: Json; p_desde?: string | null }; Returns: undefined }
      /**
       * Minha equipe: a cadeia INTEIRA abaixo de mim, e vazia se eu não tiver
       * papel de Gestor (`team_lead`) ou acima. É a mesma função que as policies
       * de metas, feedbacks, PDI e checklists consultam, por isso o app deve
       * chamá-la em vez de refazer a consulta (ver `src/lib/team.ts`).
       */
      my_managed_memberships: {
        Args: Record<PropertyKey, never>
        Returns: { user_id: string; tenant_id: string }[]
      }
      my_owned_planner_board_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      planner_move_task_to_board: { Args: { p_task: string; p_to_board: string; p_to_bucket: string }; Returns: undefined }
      planner_duplicate_board: { Args: { p_board: string; p_name: string; p_with_tasks: boolean }; Returns: string }
      my_planner_board_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      my_visible_planner_board_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      manages_user: {
        Args: { p_owner: string; p_tenant: string }
        Returns: boolean
      }
      create_tenant_with_owner: {
        Args: { p_name: string; p_slug: string }
        Returns: {
          created_at: string
          id: string
          name: string
          slug: string
          updated_at: string
        }[]
      }
      current_tenant_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      dashboard_stats: { Args: { p_tenant: string }; Returns: Json }
      has_tenant_role: {
        Args: {
          p_roles: Database["public"]["Enums"]["member_role"][]
          p_tenant: string
        }
        Returns: boolean
      }
      is_tenant_member: { Args: { p_tenant: string }; Returns: boolean }
      set_openai_settings: {
        Args: { p_key: string; p_model: string; p_clear?: boolean }
        Returns: undefined
      }
      is_super_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      // Sugestões: toda escrita é por aqui (o cliente só lê as tabelas)
      participa_sugestoes: { Args: Record<PropertyKey, never>; Returns: boolean }
      pode_triar_sugestoes: { Args: Record<PropertyKey, never>; Returns: boolean }
      sugestao_criar: { Args: { p_titulo: string; p_descricao: string; p_modulo: string | null; p_imagens: string[] }; Returns: string }
      sugestao_editar: { Args: { p_id: string; p_titulo: string; p_descricao: string; p_modulo: string | null; p_imagens: string[] }; Returns: string[] }
      sugestao_apagar: { Args: { p_id: string }; Returns: string[] }
      sugestao_curtir: { Args: { p_id: string; p_curtir: boolean }; Returns: number }
      sugestao_comentar: { Args: { p_id: string; p_texto: string }; Returns: string }
      sugestao_editar_comentario: { Args: { p_id: string; p_texto: string }; Returns: undefined }
      sugestao_apagar_comentario: { Args: { p_id: string }; Returns: undefined }
      sugestao_seguir: { Args: { p_id: string; p_segue: boolean }; Returns: undefined }
      sugestao_triar: { Args: { p_id: string; p_status: Database["public"]["Enums"]["sugestao_status"]; p_resposta: string | null; p_duplicada_de: string | null; p_artigo_slug: string | null }; Returns: undefined }
      sugestao_moderar: { Args: { p_id: string; p_ocultar: boolean; p_motivo: string | null }; Returns: undefined }
      sugestao_moderar_comentario: { Args: { p_id: string; p_ocultar: boolean }; Returns: undefined }
      formulario_gere: { Args: { p_form: string }; Returns: boolean }
      formulario_sou_publico: { Args: { p_form: string }; Returns: boolean }
      formulario_historico_aberto: { Args: { p_form: string }; Returns: boolean }
      formulario_criar: { Args: Record<PropertyKey, never>; Returns: string }
      formulario_salvar: { Args: { p_id: string; p_dados: Json }; Returns: undefined }
      formulario_publicar: { Args: { p_id: string }; Returns: number }
      // ausente da publicação (ou de hoje) até p_ate; vazio para quem não pode ver ausentes
      formulario_ausentes: { Args: { p_form: string; p_ate: string | null }; Returns: { user_id: string; ate: string | null }[] }
      formulario_encerrar: { Args: { p_id: string }; Returns: undefined }
      formulario_apagar: { Args: { p_id: string }; Returns: string[] }
      formulario_duplicar: { Args: { p_id: string }; Returns: string }
      formulario_pode_enviar: { Args: { p_form: string }; Returns: string | null }
      formulario_responder: { Args: { p_form: string; p_respostas: Json; p_arquivos: string[] }; Returns: string }
      formulario_editar_resposta: { Args: { p_resposta: string; p_respostas: Json; p_arquivos: string[] }; Returns: string[] }
      formulario_apagar_resposta: { Args: { p_resposta: string }; Returns: string[] }
      formulario_resumo: { Args: { p_form: string }; Returns: Json }
      formulario_pendentes: { Args: { p_form: string }; Returns: Json }
      formulario_opcoes_publico: { Args: Record<PropertyKey, never>; Returns: Json }
      // notificações no celular: as do app (sessão) e as da rota /api/push (service role)
      push_inscrever: { Args: { p_endpoint: string; p_p256dh: string; p_auth: string; p_aparelho: string }; Returns: undefined }
      push_cancelar: { Args: { p_endpoint: string }; Returns: undefined }
      push_status: { Args: { p_endpoint: string }; Returns: boolean }
      push_teste: { Args: { p_tenant: string }; Returns: boolean }
      push_para_enviar: {
        Args: { p_segredo: string; p_ids: string[] }
        Returns: {
          notification_id: string; type: string; title: string; body: string | null
          demanda_id: string | null; planner_board_id: string | null; ticket_id: string | null
          endpoint: string; p256dh: string; chave_auth: string
          /** false: o aparelho ficou parado além do tempo da pessoa (aviso sai sem conteúdo) */
          sessao_viva: boolean
          /** comunicado (04/12/2026): tocar abre o comunicado */
          comunicado_id: string | null
          /** rede social (07/12/2026): tocar abre a publicação */
          feed_post_id: string | null
        }[]
      }
      push_resultado: { Args: { p_segredo: string; p_ok: string[]; p_expiradas: string[] }; Returns: undefined }
      push_vapid: { Args: Record<PropertyKey, never>; Returns: { publica: string | null; privada: string | null }[] }
      push_vapid_definir: { Args: { p_publica: string; p_privada: string }; Returns: string }
      // acesso às telas por nível e por pessoa (null = sem restrição)
      minhas_telas: { Args: { p_tenant: string }; Returns: string[] | null }
      acesso_telas_listar: { Args: { p_tenant: string }; Returns: Json }
      acesso_telas_definir_nivel: { Args: { p_tenant: string; p_nivel: string; p_modulos: string[] | null }; Returns: undefined }
      acesso_telas_definir_pessoa: { Args: { p_tenant: string; p_user: string; p_modo: string; p_modulos: string[] | null }; Returns: undefined }
      // sessão encerrada por falta de uso (minutos; null = sem limite)
      minha_inatividade: { Args: { p_tenant: string }; Returns: number | null }
      sessao_listar: { Args: { p_tenant: string }; Returns: Json }
      sessao_definir_padrao: { Args: { p_tenant: string; p_minutos: number | null }; Returns: undefined }
      sessao_definir_nivel: { Args: { p_tenant: string; p_nivel: string; p_minutos: number | null }; Returns: undefined }
      push_em_uso: { Args: { p_endpoint: string }; Returns: undefined }
      // Troca obrigatória da senha definida por terceiro. `marcar_troca_pendente`
      // NÃO entra de propósito: ela é revogada de `authenticated` (quem marca são
      // as RPCs de criação e o reset por admin, por dentro), e este arquivo
      // descreve o privilégio, não só o schema.
      minha_troca_pendente: { Args: Record<PropertyKey, never>; Returns: boolean }
      // `training_materialize_exec` NÃO entra: é a engrenagem, revogada de
      // `authenticated`. O app chama a porta com guarda.
      training_materialize: { Args: { p_training: string }; Returns: number }
      /** owner, admin, hr OU quem tem a marca de gestão de treinamentos */
      gere_treinamentos: { Args: { p_tenant: string }; Returns: boolean }
      pode_gerir_treinamento: { Args: { p_training: string }; Returns: boolean }
      pode_gerir_turma: { Args: { p_session: string }; Returns: boolean }
      pode_gerir_trilha: { Args: { p_path: string }; Returns: boolean }
      /** materializa as matrículas dos passos; devolve quantas criou */
      trilha_materialize: { Args: { p_path: string }; Returns: number }
      treinamento_iniciar: { Args: { p_enrollment: string }; Returns: undefined }
      /** devolve o código do certificado emitido */
      treinamento_concluir: { Args: { p_enrollment: string }; Returns: string }
      /** devolve o id da tentativa (a em andamento, se já houver) */
      prova_iniciar: { Args: { p_enrollment: string }; Returns: string }
      prova_responder: { Args: { p_attempt: string; p_question: string; p_answer: Json }; Returns: undefined }
      prova_enviar: { Args: { p_attempt: string }; Returns: undefined }
      prova_corrigir: { Args: { p_answer: string; p_score: number; p_feedback?: string | null }; Returns: undefined }
      prova_reabrir: { Args: { p_enrollment: string }; Returns: undefined }
      /** conclusão anterior ao sistema, com a data real; devolve a matrícula criada */
      training_importar_historico: {
        Args: {
          p_training: string
          p_user: string
          p_completed: string
          p_score?: number | null
          p_instructor?: string | null
        }
        Returns: string
      }
      // Punições. `punicao_documento` devolve o CPF daquela pessoa, e só dela:
      // `tenant_dados_pessoais` exige owner/admin/manager/hr e barraria o gestor
      // de equipe, que é justamente quem aplica a punição.
      punicao_submeter: { Args: { p_id: string }; Returns: undefined }
      punicao_decidir: { Args: { p_id: string; p_aprovar: boolean; p_nota?: string | null }; Returns: undefined }
      punicao_cancelar: { Args: { p_id: string; p_nota?: string | null }; Returns: undefined }
      punicao_documento: { Args: { p_id: string }; Returns: Json }
      // Absenteísmos. `absenteismo_atestado` é a ÚNICA porta de leitura do dado
      // clínico: a tabela filha existe para o CID não viajar na listagem, e essa
      // separação só vale enquanto ninguém abrir uma segunda porta.
      absenteismo_confirmar: { Args: { p_id: string }; Returns: undefined }
      // "Continua ausente" (LUIZ, 17/11/2026): estende o lançamento em aberto até p_ate
      absenteismo_continua_ausente: { Args: { p_id: string; p_ate: string }; Returns: undefined }
      absenteismo_marcar_ponto: { Args: { p_id: string; p_lancado: boolean }; Returns: undefined }
      // envia ao DP; os dias sem comparecer que o documento não cobre viram falta à parte, e o trecho
      // abonado ou compensado (p_abono_*, p_tratamento, 27/11/2026) vai à parte com o motivo Abono ou
      // Compensação. Devolve { faltas: uuid[], abono: uuid | null, tratamento }
      absenteismo_confirmar_e_separar: {
        Args: { p_id: string; p_abono_inicio?: string; p_abono_fim?: string; p_tratamento?: "abono" | "compensacao" }
        Returns: { faltas: string[]; abono: string | null; tratamento?: string } | string[]
      }
      absenteismo_decidir: { Args: { p_id: string; p_aprovar: boolean; p_nota?: string | null }; Returns: undefined }
      // Períodos que se cruzam (LUIZ, 01/12/2026): o retorno é `ConferenciaDePeriodo`
      // (src/lib/absenteismo-cruzamento.ts); na fila do DP, um `Cruzamento` por id
      absenteismo_conferir_periodo: {
        Args: {
          p_tenant: string; p_user: string; p_inicio: string; p_fim: string
          p_excluir?: string | null; p_parcial?: boolean; p_falta?: boolean
        }
        Returns: Json
      }
      absenteismo_cruzamentos_na_fila: { Args: { p_tenant: string }; Returns: Json }
      absenteismo_cancelar: { Args: { p_id: string; p_nota?: string | null }; Returns: undefined }
      absenteismo_atestado: { Args: { p_id: string }; Returns: Json }
      // CPF do colaborador do lançamento, para o "Ver" (mesma guarda de quem vê o lançamento)
      absenteismo_cpf: { Args: { p_id: string }; Returns: string | null }
      // quem recebe o comunicado deste lançamento: só o service role (traz e-mail pessoal)
      // `p_etapa`: aviso da ausência, decisão do DP ou as duas (08/12/2026)
      absenteismo_destinatarios: { Args: { p_lancamento: string; p_etapa?: "aviso" | "decisao" | "ambas" }; Returns: { email: string; nome: string | null; origem: string }[] }
      // o resumo do horário (12:00 ou 18:00): só o servidor, com o segredo do Vault
      absenteismo_resumo_pegar: { Args: { p_segredo: string; p_agora?: string }; Returns: Json }
      // quem cada regra alcança hoje, sem o e-mail (regra_id nulo = os gestores); owner/admin/RH
      absenteismo_alcance_das_regras: { Args: { p_tenant: string }; Returns: { regra_id: string | null; user_id: string; nome: string; tem_email: boolean }[] }
      // Importação do histórico (só o proprietário). As linhas chegam já resolvidas
      // pelo servidor do app; p_simular=true faz tudo e desfaz (a prévia).
      // Fora de Insert/Update de propósito: `importado` só nasce por esta RPC.
      absenteismo_importar: { Args: { p_tenant: string; p_linhas: Json; p_simular?: boolean }; Returns: Json }
      chamados_importar: { Args: { p_tenant: string; p_linhas: Json; p_simular?: boolean }; Returns: Json }
      // comunicados de antes do sistema: entram EM ABERTO, no nome do gestor atual, sem e-mail (só o proprietário)
      absenteismo_importar_comunicados: { Args: { p_tenant: string; p_linhas: Json; p_simular?: boolean }; Returns: Json }
      // falta sem término (LUIZ, 17/11/2026): o DP encerra com o último dia; nulo reabre
      absenteismo_encerrar_falta: { Args: { p_id: string; p_ultimo_dia: string | null }; Returns: undefined }
      // afastamento sem término (LUIZ, 14/12/2026): outro dia para conferir no INSS
      absenteismo_marcar_revisao: { Args: { p_id: string; p_data: string }; Returns: undefined }
      // Férias. Os períodos viajam em jsonb [{inicio, fim, abono, decimo}];
      // `p_hoje` vem do cliente porque o servidor está em UTC (lição do
      // occurred_on do absenteísmo). Só a efetivação escreve em
      // employee_absences.
      ferias_solicitar: { Args: { p_tenant: string; p_periodos: Json; p_hoje?: string }; Returns: undefined }
      // `p_justificativa_dobro`: só o DP; permite gozo depois do prazo de concessão
      ferias_lancar: { Args: { p_tenant: string; p_user: string; p_periodos: Json; p_hoje?: string; p_justificativa_dobro?: string | null; p_excecao?: Json | null }; Returns: undefined }
      ferias_decidir: { Args: { p_id: string; p_aprovar: boolean; p_nota?: string | null }; Returns: undefined }
      ferias_reenviar: { Args: { p_id: string; p_inicio: string; p_fim: string; p_abono?: number; p_decimo?: boolean; p_hoje?: string }; Returns: undefined }
      ferias_cancelar: { Args: { p_id: string; p_nota?: string | null }; Returns: undefined }
      ferias_efetivar: { Args: { p_id: string; p_desconta_rv?: boolean; p_nota?: string | null }; Returns: undefined }
      ferias_contexto_efetivacao: { Args: { p_id: string }; Returns: Json }
      ferias_reagendar: { Args: { p_id: string; p_inicio: string; p_fim: string; p_abono?: number; p_decimo?: boolean; p_hoje?: string }; Returns: undefined }
      // escopo decidido DENTRO da RPC: DP/manager = empresa, team_lead = cadeia, member = só ele
      ferias_painel: { Args: { p_tenant: string; p_hoje?: string; p_unit_ids?: string[] | null }; Returns: Json }
      ferias_periodos_aquisitivos: {
        Args: { p_tenant: string; p_user: string; p_hoje?: string; p_excluir?: string | null }
        Returns: {
          aq_inicio: string; aq_fim: string; concessivo_fim: string
          dias_direito: number; dias_usados: number; abono_usado: number
          saldo: number; qtd_periodos: number; situacao: string
          // "folha" (relatório importado) ou "admissao" (empresa que não importa)
          origem: string; referencia: string | null; gozados_folha: number
          limite_gozo: string | null; tem14: boolean
        }[]
      }
      // Períodos aquisitivos da folha (relatório "Programação de Férias").
      // As tabelas `ferias_importacoes` e `ferias_aquisitivos` não têm grant:
      // escrita só por esta RPC (DP), leitura pelas duas abaixo.
      ferias_importar_aquisitivos: {
        Args: { p_tenant: string; p_referencia: string; p_data_base: string | null; p_arquivo: string; p_pessoas: Json; p_recusadas?: Json }
        Returns: Json
      }
      // { usaFolha, ultima: { referencia, dataBase, importadoEm, importadoPor, pessoas, periodos } | null } (ultima só para o DP)
      ferias_situacao_importacao: { Args: { p_tenant: string }; Returns: Json }
      // { padrao: data, pessoas: { user_id: data } }: corte do registro direto (só histórico antes dele)
      ferias_cortes_historico: { Args: { p_tenant: string }; Returns: Json }
      // lançamento em lote: cada pessoa passa por ferias_lancar; prévia desfaz tudo. [{ user_id, ok, erro }]
      ferias_lancar_lote: { Args: { p_tenant: string; p_lancamentos: Json; p_hoje: string; p_somente_validar?: boolean }; Returns: Json }
      // modelo do lote: quem só o gestor lança, na alçada de quem baixa, com o saldo (ModeloLotePessoa[])
      ferias_modelo_lancamento: { Args: { p_tenant: string; p_hoje?: string }; Returns: Json }
      // "ok" ou "senha_incorreta" (a senha de quem escolhe é conferida no banco)
      ferias_escolher_decimo: { Args: { p_tenant: string; p_ano: number; p_quer: boolean; p_senha: string }; Returns: string }
      ferias_escolhas_decimo: { Args: { p_tenant: string; p_user: string }; Returns: Json }
      ferias_reabrir_decimo: { Args: { p_tenant: string; p_user: string; p_ano: number }; Returns: undefined }
      ferias_painel_decimo: { Args: { p_tenant: string; p_ano: number; p_unit_ids?: string[] | null }; Returns: Json }
      ferias_a_programar: { Args: { p_tenant: string; p_unit_ids?: string[] | null }; Returns: Json }
      demanda_comentar: { Args: { p_demanda: string; p_body: string; p_anexos?: Json }; Returns: string }
      // DP: previsões aprovadas que esperam o operacional escolher o 13º (a efetivação recusa até lá)
      ferias_efetivacao_aguardando_decimo: { Args: { p_tenant: string }; Returns: { solicitacao_id: string; prazo: string }[] }
      // férias que cruzam [p_inicio, p_fim]: fato + solicitada/aprovada, escopo decidido dentro (AgendaItem[])
      ferias_agenda: { Args: { p_tenant: string; p_inicio: string; p_fim: string; p_unit_ids?: string[] | null }; Returns: Json }
      // Situação do colaborador, CALCULADA: o afastamento ou a licença em vigor
      // hoje (fuso do Brasil). `situacao` = motivo, ou o tipo sem motivo;
      // `retorno` nulo = sem data de retorno. DP e Gerencial veem a empresa,
      // Gestor a própria cadeia, o resto nada.
      colaboradores_situacoes: {
        Args: { p_tenant: string }
        Returns: {
          user_id: string
          situacao: string
          desde: string
          retorno: string | null
          observacao: string | null
        }[]
      }
      // Chat interno. Criar conversa mexe em canal + membros na mesma
      // transação, com dedup de DM; a visão geral devolve só os canais de quem
      // chama (a de administração é outra função).
      chat_criar_dm: { Args: { p_tenant: string; p_alvo: string }; Returns: string }
      chat_criar_grupo: { Args: { p_tenant: string; p_nome: string; p_membros: string[] }; Returns: string }
      // editar e apagar são o ÚNICO caminho de mutação de chat_messages (a
      // tabela não tem grant nem policy de update); apagar é tombstone
      chat_editar_mensagem: { Args: { p_id: string; p_body: string }; Returns: undefined }
      chat_apagar_mensagem: { Args: { p_id: string }; Returns: undefined }
      // administração: gestão de grupo (dono OU owner/admin/hr), remoção de
      // mensagem pela administração, bloqueio no chat e visão de todas as conversas
      chat_renomear_grupo: { Args: { p_id: string; p_nome: string }; Returns: undefined }
      chat_encerrar_grupo: { Args: { p_id: string; p_encerrar: boolean }; Returns: undefined }
      chat_transferir_dono: { Args: { p_id: string; p_novo: string }; Returns: undefined }
      chat_gerir_membros: { Args: { p_id: string; p_adicionar: string[]; p_remover: string[] }; Returns: undefined }
      chat_apagar_mensagem_admin: { Args: { p_id: string }; Returns: undefined }
      chat_banir: { Args: { p_tenant: string; p_user: string; p_motivo?: string | null }; Returns: undefined }
      chat_desbanir: { Args: { p_tenant: string; p_user: string }; Returns: undefined }
      // busca no histórico: SECURITY INVOKER, a RLS de select dá o alcance
      chat_buscar: {
        Args: {
          p_q: string; p_autor?: string | null; p_canal?: string | null
          p_de?: string | null; p_ate?: string | null; p_lim?: number
        }
        Returns: {
          id: string; channel_id: string; author_id: string
          body: string | null; created_at: string
        }[]
      }
      chat_overview_admin: {
        Args: { p_tenant: string }
        Returns: {
          channel_id: string; kind: Database["public"]["Enums"]["chat_channel_kind"]
          name: string | null; avatar_path: string | null; closed_at: string | null
          membros: Json
          last_body: string | null; last_author: string | null
          last_at: string | null; last_deleted: boolean
        }[]
      }
      // foto do grupo: grava/limpa o path (dono do grupo ou administração)
      chat_definir_foto: { Args: { p_id: string; p_path: string | null }; Returns: undefined }
      chat_overview: {
        Args: Record<string, never>
        Returns: {
          channel_id: string; kind: Database["public"]["Enums"]["chat_channel_kind"]
          name: string | null; avatar_path: string | null; closed_at: string | null
          role: Database["public"]["Enums"]["chat_member_role"]; muted: boolean
          last_read_at: string; unread: number; membros: Json
          last_body: string | null; last_author: string | null
          last_at: string | null; last_deleted: boolean
        }[]
      }
      // Alerta dos 15 dias (art. 60 §3º da Lei 8.213/91): soma por categoria de
      // CID em 60 dias e por períodos encadeados.
      absenteismo_inss: { Args: { p_tenant: string; p_user: string; p_ate?: string | null }; Returns: Json }
      // O relatório do RH: é a ÚNICA porta que junta CPF e dado clínico na mesma
      // linha, e por isso a guarda no corpo é owner/admin/hr.
      absenteismo_relatorio: {
        Args: { p_tenant: string; p_de: string; p_ate: string; p_units?: string[] | null }
        Returns: {
          unidade: string | null; setor: string | null; subsetor: string | null
          data: string; mes: string; matricula: string | null; cpf: string | null
          colaborador: string | null; inicio: string | null; fim: string | null
          dias: number | null; retorno: string | null; tipo: string | null
          observacao: string | null; cid: string | null; cid_descricao: string | null
          cid_categoria: string | null; cid_categoria_descricao: string | null
          medico: string | null; crm: string | null; hospital: string | null
          horario: string | null; primeiro_dia: string | null; acidente_trabalho: string; tipo_atestado: string | null
          abonada: string; acompanhado: string | null; parentesco: string | null
          alerta_inss: string | null; situacao: string
          funcao: string | null; comportamento: Database["public"]["Enums"]["absence_kind"] | null
          desconta_rv: string | null; horas: string | null
          lancado_por: string | null; decidido_por: string | null; observacao_decisao: string | null
          hora_inicial: string | null; hora_final: string | null
        }[]
      }
      concluir_troca_de_senha: { Args: { p_user: string }; Returns: undefined }
      platform_set_active_tenant: { Args: { p_tenant: string }; Returns: undefined }
      email_by_cpf: { Args: { p_cpf: string }; Returns: string }
      // Recuperação de senha. As duas rodam ANTES do login, então são revogadas
      // até de `authenticated`: só o service role, de dentro do servidor, chama.
      // `destino_de_recuperacao` distingue o e-mail de AUTENTICAÇÃO (que o
      // generateLink exige) do e-mail de CONTATO (para onde a mensagem vai).
      destino_de_recuperacao: { Args: { p_identificador: string }; Returns: Json }
      recuperacao_avisar_dp: { Args: { p_user: string; p_tenant: string }; Returns: undefined }
      identificador_de_recuperacao: { Args: { p_user: string }; Returns: string }
      create_action: { Args: { p_data: Json }; Returns: Json }
      update_action: { Args: { p_id: string; p_data: Json }; Returns: Json }
      acoes_da_pagina: { Args: { p_ids: string[] }; Returns: Json }
      // Rede social do Início (07/12/2026).
      feed_aceitar_regras: { Args: { p_tenant: string }; Returns: undefined }
      feed_publicar: { Args: { p_tenant: string; p_texto: string; p_tipo: string; p_midias: string[]; p_reconhecidos: string[]; p_marcados: string[]; p_mencoes: string[] }; Returns: string }
      feed_editar: { Args: { p_post: string; p_texto: string; p_marcados: string[]; p_mencoes: string[] }; Returns: undefined }
      feed_desmarcar: { Args: { p_post: string }; Returns: undefined }
      // Entrevista de absenteísmo (09/12/2026)
      absenteismo_entrevistas_lista: { Args: { p_tenant: string; p_de: string; p_ate: string }; Returns: Json }
      absenteismo_entrevista_registrar: { Args: { p_id: string; p_data: string }; Returns: undefined }
      absenteismo_entrevista_desfazer: { Args: { p_id: string }; Returns: undefined }
      absenteismo_entrevista_dispensar: { Args: { p_id: string; p_motivo: string }; Returns: undefined }
      absenteismo_entrevista_link_salvar: { Args: { p_tenant: string; p_link: string }; Returns: undefined }
      absenteismo_entrevistas_pegar: { Args: { p_segredo: string }; Returns: Json }
      // "Ver como" (09/12/2026): só o Proprietário, 30 min, somente leitura
      ver_como_iniciar: { Args: { p_tenant: string; p_alvo: string }; Returns: string }
      ver_como_encerrar: { Args: { p_token: string }; Returns: undefined }
      ver_como_atual: { Args: Record<string, never>; Returns: Json }
      // Perfil do colaborador e diretório "Pessoas" (09/12/2026)
      pessoa_perfil: { Args: { p_tenant: string; p_user: string }; Returns: Json }
      pessoas_diretorio: { Args: { p_tenant: string }; Returns: Json }
      comunicados_pode_gerir: { Args: { p_tenant: string }; Returns: boolean }
      calendario_periodo: { Args: { p_tenant: string; p_de: string; p_ate: string }; Returns: Json }
      calendario_salvar: { Args: { p_tenant: string; p_id: string | null; p_dados: Json }; Returns: string }
      calendario_excluir: { Args: { p_id: string }; Returns: undefined }
      calendario_pode_cadastrar: { Args: { p_tenant: string }; Returns: boolean }
      checklist_pode_criar: { Args: { p_tenant: string }; Returns: boolean }
      // CNH e toxicológico (LUIZ, 11/12/2026): tabelas sem grant, tudo por estas RPCs
      seg_docs_pode_gerir: { Args: { p_tenant: string }; Returns: boolean }
      seg_docs_painel: { Args: { p_tenant: string; p_unit_ids?: string[] | null }; Returns: Json }
      seg_doc_minha: { Args: { p_tenant: string }; Returns: Json }
      seg_cnh_salvar: { Args: { p_tenant: string; p_user: string; p_numero: string | null; p_categoria: string | null; p_expedicao: string | null; p_vencimento: string }; Returns: undefined }
      seg_toxicologico_salvar: { Args: { p_tenant: string; p_user: string; p_data_exame: string | null; p_vencimento: string | null }; Returns: undefined }
      seg_docs_historico_da_pessoa: { Args: { p_tenant: string; p_user: string }; Returns: Json }
      seg_doc_funcoes_listar: { Args: { p_tenant: string }; Returns: Json }
      seg_doc_funcao_salvar: { Args: { p_tenant: string; p_funcao: string; p_exige_cnh: boolean; p_categoria_minima: string | null; p_exige_toxicologico: boolean }; Returns: undefined }
      seg_docs_avisos_ligar: { Args: { p_tenant: string; p_ligado: boolean }; Returns: undefined }
      seg_cnh_importar: { Args: { p_tenant: string; p_linhas: Json; p_simular: boolean }; Returns: Json }
      seg_cnh_envio_registrar: { Args: { p_tenant: string; p_user: string; p_arquivo: string; p_arquivo_nome: string; p_lido: Json; p_status: string; p_motivo: string | null; p_numero: string | null; p_categoria: string | null; p_expedicao: string | null; p_vencimento: string | null }; Returns: string }
      seg_cnh_envios_para_conferir: { Args: { p_tenant: string }; Returns: Json }
      reuniao_reabrir_registro: { Args: { p_id: string }; Returns: Json }
      seg_cnh_envio_confirmar: { Args: { p_envio: string; p_user: string; p_numero: string; p_categoria: string; p_expedicao: string; p_vencimento: string }; Returns: string[] }
      seg_cnh_envio_resolver: { Args: { p_envio: string; p_aplicar: boolean; p_numero: string | null; p_categoria: string | null; p_expedicao: string | null; p_vencimento: string | null; p_motivo: string | null }; Returns: undefined }
      seg_cnh_envio_arquivo: { Args: { p_envio: string }; Returns: string | null }
      seg_cnh_arquivo: { Args: { p_tenant: string; p_user: string }; Returns: string | null }
      seg_docs_resumo_ler: { Args: { p_tenant: string }; Returns: Json }
      seg_docs_resumo_salvar: { Args: { p_tenant: string; p_niveis: string[] }; Returns: undefined }
      seg_docs_pegar: { Args: { p_segredo: string }; Returns: Json }
      reuniao_no_calendario: { Args: { p_series: string; p_ligado: boolean }; Returns: undefined }
      perfil_publico_salvar: { Args: { p_tenant: string; p_ramal: string; p_sobre: string }; Returns: undefined }
      feed_pagina_da_pessoa: { Args: { p_tenant: string; p_user: string; p_filtro: string; p_antes: string | null; p_limite: number }; Returns: Json }
      feed_excluir: { Args: { p_post: string }; Returns: undefined }
      feed_fixar: { Args: { p_post: string; p_fixar: boolean }; Returns: undefined }
      feed_curtir: { Args: { p_post: string; p_curtir: boolean }; Returns: number }
      feed_comentar: { Args: { p_post: string; p_texto: string; p_mencoes: string[] }; Returns: string }
      feed_excluir_comentario: { Args: { p_comentario: string }; Returns: undefined }
      feed_denunciar: { Args: { p_post: string; p_comentario: string | null; p_motivo: string | null }; Returns: undefined }
      feed_pagina: { Args: { p_tenant: string; p_antes?: string | null; p_limite?: number }; Returns: Json }
      feed_publicacao: { Args: { p_post: string }; Returns: Json }
      feed_comentarios_do_post: { Args: { p_post: string }; Returns: Json }
      feed_curtidas_do_post: { Args: { p_post: string }; Returns: Json }
      feed_novas_desde: { Args: { p_tenant: string; p_desde: string }; Returns: number }
      inicio_datas_proximas: {
        Args: { p_tenant: string; p_dias?: number }
        Returns: { user_id: string; nome: string | null; avatar: string | null; dia: string; tipo: string; anos: number | null }[]
      }
      // Regras de uso do Feed (08/12/2026): versão em vigor e quando a pessoa a aceitou
      feed_minhas_regras: { Args: { p_tenant: string }; Returns: Json }
      feed_regras_versao: { Args: Record<string, never>; Returns: number }
      // quadro "Para você" do Início: { acoesAtrasadas, acoesNoPrazo, comunicadosNaoVistos }
      inicio_para_voce: { Args: { p_tenant: string }; Returns: Json }
      // Comunicados (04/12/2026).
      comunicado_salvar: { Args: { p_tenant: string; p_id: string | null; p_dados: Json }; Returns: string }
      comunicado_enviar: { Args: { p_id: string }; Returns: Json }
      // quem fica ausente de hoje até p_ate (null = sem data de fim); `ate` null = sem retorno previsto
      comunicado_ausentes: { Args: { p_tenant: string; p_ate: string | null }; Returns: { user_id: string; ate: string | null }[] }
      comunicado_registrar_emails: { Args: { p_id: string; p_users: string[] }; Returns: undefined }
      comunicado_retirar: { Args: { p_id: string }; Returns: undefined }
      comunicado_apagar: { Args: { p_id: string }; Returns: string | null }
      comunicado_marcar_visto: { Args: { p_id: string }; Returns: undefined }
      comunicados_painel: { Args: { p_tenant: string }; Returns: { comunicado_id: string; destinatarios: number; vistos: number; emails: number }[] }
      // Ausentes agora (07/12/2026): quem não está disponível numa data, a empresa toda.
      ausentes_em: {
        Args: { p_tenant: string; p_data: string; p_unidades?: string[] | null }
        Returns: {
          user_id: string; nome: string | null; matricula: string | null; setor: string | null; funcao: string | null
          gestor: string | null; unidades: string | null; tipo: string; desde: string
          /** null = sem data de retorno */
          ate: string | null
          situacao: string; parcial: string | null
        }[]
      }
      // Tamanhos de uniforme e EPI (04/12/2026): a escrita é só por estas RPCs.
      tamanhos_salvar: { Args: { p_tenant: string; p_user: string; p_tamanhos: Json }; Returns: number }
      tamanho_peca_salvar: { Args: { p_tenant: string; p_id: string | null; p_nome: string; p_opcoes: string[]; p_ativo?: boolean }; Returns: string }
      tamanho_pecas_ordenar: { Args: { p_tenant: string; p_ids: string[] }; Returns: undefined }
      pode_criar_reuniao: { Args: { p_tenant: string }; Returns: boolean }
      pode_redefinir_senha: { Args: { p_user: string }; Returns: boolean }
      reuniao_niveis_pessoas: { Args: Record<PropertyKey, never>; Returns: Json }
      reuniao_convites_pegar: {
        Args: { p_segredo: string }
        Returns: { o_series: string; o_user: string; o_metodo: string }[]
      }
      reuniao_convites_concluir: {
        Args: { p_segredo: string; p_series: string; p_users: string[]; p_metodo: string }
        Returns: undefined
      }
      import_action: { Args: { p_data: Json }; Returns: Json }
      demanda_set_problem: { Args: { p_demanda: string; p_texto: string }; Returns: undefined }
      search_action_ids: { Args: { p_filters?: Json; p_limit?: number; p_offset?: number }; Returns: Json }
      meeting_follow_action_ids: { Args: { p_series: string; p_occurrence: string; p_cutoff: string }; Returns: string[] }
      employee_contract_history: { Args: { p_user: string }; Returns: Json }
      employee_movement_history: { Args: { p_user: string }; Returns: Json }
      action_filter_options: { Args: Record<string, never>; Returns: Json }
      auth_throttle_check: { Args: { p_chaves: Json }; Returns: Json }
      auth_throttle_falha: { Args: { p_chaves: Json }; Returns: Json }
      auth_throttle_sucesso: { Args: { p_chaves: Json }; Returns: undefined }
      modulos_em_construcao: { Args: Record<string, never>; Returns: string[] }
      meu_perfil_pessoal: {
        Args: Record<string, never>
        Returns: {
          cpf: string | null
          phone: string | null
          birth_date: string | null
          gender: Database["public"]["Enums"]["gender_type"] | null
          email: string | null
        }[]
      }
      tenant_dados_pessoais: {
        Args: { p_tenant?: string }
        Returns: {
          id: string
          cpf: string | null
          phone: string | null
          birth_date: string | null
          gender: Database["public"]["Enums"]["gender_type"] | null
          email: string | null
        }[]
      }
      // Desligamento pela ficha (o mesmo da coluna Demissão da importação). Data
      // = desliga e corta o acesso; null em quem estava desligado = desfaz. DP só.
      colaborador_definir_desligamento: {
        Args: { p_tenant: string; p_user: string; p_data: string | null }
        Returns: undefined
      }
      // Os mesmos dados, mas só da CADEIA de quem chama (my_managed_memberships):
      // a planilha que o gestor exporta em Minha equipe. Exige papel de Gestor ou acima.
      equipe_dados_pessoais: {
        Args: { p_tenant: string }
        Returns: {
          id: string
          cpf: string | null
          phone: string | null
          birth_date: string | null
          gender: Database["public"]["Enums"]["gender_type"] | null
          email: string | null
        }[]
      }
      catalog_usage: {
        Args: { p_tenant: string }
        Returns: {
          pilar_ids: string[] | null
          secao_ids: string[] | null
          bloco_ids: string[] | null
          item_ids: string[] | null
          kpi_ids: string[] | null
          tool_ids: string[] | null
          department_ids: string[] | null
          subdepartment_ids: string[] | null
          position_ids: string[] | null
          level_ids: string[] | null
          sector_ids: string[] | null
          category_ids: string[] | null
          competency_ids: string[] | null
        }[]
      }
      demanda_comment: { Args: { p_demanda: string; p_body: string }; Returns: undefined }
      add_demanda_comment_import: { Args: { p_demanda: string; p_body: string; p_actor?: string | null; p_at?: string | null; p_author_label?: string | null }; Returns: undefined }
      demanda_set_status: { Args: { p_demanda: string; p_status: Database["public"]["Enums"]["action_status"] }; Returns: undefined }
      demanda_request: { Args: { p_demanda: string; p_type: string; p_new_due: string | null; p_note: string }; Returns: undefined }
      demanda_decide: { Args: { p_request: string; p_approve: boolean; p_note: string }; Returns: undefined }
      demanda_reopen: { Args: { p_demanda: string; p_note: string }; Returns: undefined }
      demanda_cancel: { Args: { p_demanda: string; p_note: string }; Returns: undefined }
      // transferência em lote (14/12/2026): só owner/admin, conferido na função
      acoes_transferir_pessoas: { Args: { p_tenant: string }; Returns: Json }
      acoes_transferir_lista: { Args: { p_tenant: string; p_de: string }; Returns: Json }
      acoes_transferir: {
        Args: { p_tenant: string; p_de: string; p_para: string; p_demandas: string[]; p_acoes: string[]; p_motivo?: string | null }
        Returns: Json
      }
      demanda_reassign: { Args: { p_demanda: string; p_users: Json; p_note: string }; Returns: undefined }
      demanda_assignee_submit: { Args: { p_demanda: string }; Returns: undefined }
      demanda_assignee_decide: { Args: { p_demanda: string; p_user: string; p_approve: boolean; p_note: string }; Returns: undefined }
      demanda_assignee_reopen: { Args: { p_demanda: string; p_user: string; p_note: string }; Returns: undefined }
      create_meeting: { Args: { p_data: Json }; Returns: string }
      save_meeting_series: { Args: { p_data: Json }; Returns: string }
      // cria e acerta as reservas; devolve as datas em que falta sala: [{ dia, texto }]
      reuniao_reservar: { Args: { p_series: string; p_rotina?: boolean }; Returns: Json }
      // { ocorrencia } ou, se há uma reserva avulsa de quem inicia na sala, { reserva }
      reuniao_iniciar: {
        Args: {
          p_series: string; p_salas?: string[]; p_link?: string | null; p_antecipar?: boolean
          p_proxima?: string | null; p_hora?: string | null; p_reserva?: string | null
        }
        Returns: Json
      }
      reuniao_seguinte: { Args: { p_series: string }; Returns: string | null }
      // texto quando uma das unidades da reunião está de folga na próxima data
      reuniao_folga_da_proxima: { Args: { p_series: string }; Returns: string | null }
      // "andamento" ou "pendente" (o sistema já encerrou e falta concluir o registro)
      reuniao_salvar_rascunho: { Args: { p_id: string; p_draft: Json }; Returns: string }
      // quem da lista está fora no dia da reunião: [{ userId, tipo, ate }] (08/12/2026)
      reuniao_ausentes: { Args: { p_occurrence: string; p_users: string[] }; Returns: Json }
      // só service role
      reuniao_convite_dados: { Args: { p_series: string }; Returns: Json }
      reuniao_convites_datas_pegar: { Args: { p_segredo: string }; Returns: { o_id: number; o_series: string; o_meeting: string | null }[] }
      reuniao_convites_datas_concluir: { Args: { p_segredo: string; p_id: number }; Returns: undefined }
      topup_all_series_bookings: { Args: Record<string, never>; Returns: undefined }
      easter_sunday: { Args: { p_year: number }; Returns: string }
      national_holiday_name: { Args: { p_date: string }; Returns: string | null }
      // fila dos e-mails de ações e chamados (30/11/2026): só service role, com o segredo do Vault
      envios_vencidos: { Args: Record<PropertyKey, never>; Returns: string[] }
      avisos_email_pegar: { Args: { p_segredo: string; p_max?: number }; Returns: Json[] }
      avisos_email_concluir: {
        Args: { p_segredo: string; p_lote: string; p_ok: boolean; p_para: string; p_assunto: string; p_erro?: string | null }
        Returns: undefined
      }
      is_holiday: { Args: { p_tenant: string; p_date: string }; Returns: boolean }
      // feriado de verdade (nacional ou da empresa do tipo feriado), sem os dias não trabalhados
      is_feriado_legal: { Args: { p_tenant: string; p_date: string }; Returns: boolean }
      register_meeting_occurrence: { Args: { p_data: Json }; Returns: string }
      finish_meeting_occurrence: { Args: { p_data: Json }; Returns: string }
      cancel_meeting_occurrence: { Args: { p_id: string }; Returns: undefined }
      admin_create_employee: { Args: { p_data: Json; p_password: string }; Returns: string }
      admin_update_employee: { Args: { p_user: string; p_data: Json }; Returns: undefined }
      admin_import_employees: { Args: { p_rows: Json; p_password: string; p_simular?: boolean }; Returns: Json }
      // Equipes do setor (26/11/2026): gestor e/ou subsetor com data; nulo = não muda
      equipe_transferir: { Args: { p_tenant: string; p_membros: string[]; p_subsetor: string | null; p_gestor: string | null; p_data: string }; Returns: Json }
      platform_companies: {
        Args: Record<PropertyKey, never>
        Returns: {
          id: string
          name: string
          slug: string
          status: Database["public"]["Enums"]["tenant_status"]
          created_at: string
          members_count: number
          units_count: number
          units_limit: number | null
        }[]
      }
      platform_set_units_limit: {
        Args: { p_tenant: string; p_limit: number | null }
        Returns: undefined
      }
      platform_module_matrix: {
        Args: { p_tenant: string }
        Returns: {
          unit_id: string
          unit_name: string
          module_key: string
          state: Database["public"]["Enums"]["unit_module_state"] | null
        }[]
      }
      platform_set_unit_modules: {
        Args: { p_unit: string; p_modules: string[]; p_state: Database["public"]["Enums"]["unit_module_state"] }
        Returns: undefined
      }
      platform_set_tenant_modules: {
        Args: { p_tenant: string; p_modules: string[]; p_state: Database["public"]["Enums"]["unit_module_state"] }
        Returns: undefined
      }
      platform_set_module_construction: {
        Args: { p_module: string; p_under: boolean }
        Returns: undefined
      }
      platform_module_interest: {
        Args: Record<PropertyKey, never>
        Returns: {
          module_key: string
          tenant_id: string
          tenant_name: string
          unit_id: string
          unit_name: string
          users_count: number
          hits: number
          last_at: string
        }[]
      }
      register_module_interest: {
        Args: { p_units: string[]; p_module: string }
        Returns: number
      }
      platform_stats: { Args: Record<PropertyKey, never>; Returns: Json }
      platform_create_company: {
        Args: {
          p_company: string
          p_owner_email: string
          p_owner_password: string
          p_owner_name: string
        }
        Returns: string
      }
      platform_set_company_status: {
        Args: {
          p_tenant: string
          p_status: Database["public"]["Enums"]["tenant_status"]
        }
        Returns: undefined
      }
      platform_delete_company: { Args: { p_tenant: string }; Returns: undefined }
      platform_create_owner: { Args: { p_email: string; p_password: string; p_name: string }; Returns: string }
      platform_grant_admin: { Args: { p_email: string }; Returns: undefined }
      platform_revoke_admin: { Args: { p_user: string }; Returns: undefined }
      platform_admins_list: { Args: Record<PropertyKey, never>; Returns: { user_id: string; email: string; full_name: string | null; created_at: string }[] }
      notify_users: { Args: { p_tenant: string; p_users: string[]; p_type: string; p_title: string; p_body: string; p_demanda: string | null; p_planner_board?: string | null; p_ticket?: string | null }; Returns: undefined }
      set_resend_key: { Args: { p_key: string; p_clear?: boolean }; Returns: undefined }
      platform_set_openai: { Args: { p_key: string; p_model: string; p_transcribe_model: string; p_clear?: boolean; p_vision_model?: string }; Returns: undefined }
      platform_set_resend: { Args: { p_key: string; p_clear?: boolean }; Returns: undefined }
      platform_integration_flags: { Args: Record<PropertyKey, never>; Returns: Json }
      ticket_request_conclusion: { Args: { p_ticket: string }; Returns: undefined }
      ticket_decide_conclusion: { Args: { p_ticket: string; p_approve: boolean; p_note: string }; Returns: undefined }
      // ---- segurança do trabalho ----
      is_safety_member: { Args: { p_tenant: string }; Returns: boolean }
      pode_tratar_seguranca: { Args: { p_tenant: string }; Returns: boolean }
      pode_avaliar_blitz: { Args: { p_tenant: string }; Returns: boolean }
      seg_criar_blitz: { Args: { p_data: Json }; Returns: string }
      seg_excluir_blitz: { Args: { p_id: string }; Returns: undefined }
      // perguntas da blitz: a equipe de segurança inclui e liga/desliga (owner/admin também)
      seg_blitz_pergunta_incluir: { Args: { p_name: string; p_meio_ids?: string[] }; Returns: string }
      seg_blitz_pergunta_ativar: { Args: { p_id: string; p_active: boolean }; Returns: undefined }
      seg_blitz_meus_alertas: { Args: Record<PropertyKey, never>; Returns: Json }
      seg_blitz_ja_passaram_no_mes: { Args: Record<PropertyKey, never>; Returns: Json }
      // a última blitz de cada colaborador, quando teve "não" ou bloqueio (aviso do formulário)
      seg_blitz_ultima_com_nok: { Args: Record<PropertyKey, never>; Returns: Json }
      // quem terá a blitz educativa (contratado a partir da data, nunca passou)
      seg_blitz_educativa_para: { Args: Record<PropertyKey, never>; Returns: Json }
      // a correção da blitz pelo avaliador, equipe de segurança ou administração
      seg_editar_blitz: { Args: { p_id: string; p_data: Json; p_motivo: string }; Returns: string }
      seg_blitz_registrar_tratativa: { Args: { p_alerta: string; p_em: string; p_resumo: string; p_acordo?: string | null }; Returns: undefined }
      seg_blitz_painel: { Args: { p_ano: number; p_unit_ids?: string[] | null }; Returns: Json }
      // aderência do mês (p_mes = qualquer dia do mês); alçada igual à das Análises
      seg_blitz_aderencia: { Args: { p_mes: string; p_unit_ids?: string[] | null }; Returns: Json }
      // análises num período: indicadores, aderência e recorrência, com a mesma alçada
      seg_blitz_analise: { Args: { p_de: string; p_ate: string; p_unit_ids?: string[] | null; p_so_minha_gestao?: boolean }; Returns: Json }
      seg_blitz_alertas_do_periodo: { Args: { p_de: string; p_ate: string; p_unit_ids?: string[] | null; p_so_minha_gestao?: boolean }; Returns: Json }
      pode_ver_blitz: { Args: { p_tenant: string; p_user: string }; Returns: boolean }
      seg_criar_relato: { Args: { p_data: Json }; Returns: string }
      // só o autor, e só enquanto o relato está `aberto`
      seg_editar_relato: { Args: { p_id: string; p_data: Json }; Returns: undefined }
      seg_triar_relato: { Args: { p_id: string; p_status: Database["public"]["Enums"]["seg_relato_status"]; p_nota?: string | null; p_duplicado_de?: string | null; p_causa_id?: string | null }; Returns: undefined }
      seg_alertar_gestor: { Args: { p_id: string }; Returns: number }
      seg_vincular_acao: { Args: { p_relato_id: string; p_action_id: string }; Returns: undefined }
      seg_encerrar_acidente: { Args: { p_id: string; p_retorno?: string | null }; Returns: undefined }
      seg_reabrir_acidente: { Args: { p_id: string }; Returns: undefined }
      // a unidade vem do seletor do topo, que é uma LISTA (o usuário pode ter
      // várias permitidas), e não um id só
      seg_dashboard: { Args: { p_ano: number; p_unit_ids?: string[] | null; p_tipo?: Database["public"]["Enums"]["seg_acidente_tipo"] | null }; Returns: Json }
      // 'relato' (default) ou 'acidente': itens vizinhos, 1.2 e 1.1
      seg_item_do_programa: { Args: { p_para?: string }; Returns: Json }
      seg_vincular_acao_acidente: { Args: { p_acidente_id: string; p_action_id: string }; Returns: undefined }
      seg_salvar_foco: { Args: { p_data: Json }; Returns: string }
      seg_excluir_foco: { Args: { p_id: string }; Returns: undefined }
      // vigentes para todo mundo; sugestões só para quem pode definir foco
      seg_focos_status: { Args: { p_ref?: string | null; p_dias?: number | null }; Returns: Json }
      // projeção sem relator: é a RPC, e não a tela, que escolhe as colunas
      seg_meus_alertas: { Args: Record<PropertyKey, never>; Returns: Json }
      seg_registrar_abordagem: { Args: { p_alerta: string; p_em: string; p_resumo: string; p_acordo?: string | null }; Returns: undefined }
      seg_alertas_resumo: { Args: { p_ano?: number | null }; Returns: Json }
      // exclusão é do proprietário; o audit_trigger guarda a linha apagada
      seg_excluir_relato: { Args: { p_id: string }; Returns: undefined }
      seg_excluir_acidente: { Args: { p_id: string; p_motivo: string }; Returns: undefined }
    }
    Enums: {
      agenda_frequency: "diaria" | "semanal" | "mensal" | "unica"
      agenda_log_status: "pendente" | "feito" | "parcial" | "nao_feito"
      recording_transcript_status: "pendente" | "processando" | "concluida" | "falha"
      action_status: "open" | "in_progress" | "blocked" | "done" | "cancelled"
      goal_status: "active" | "at_risk" | "achieved" | "missed" | "archived"
      // `binaria` = meta de sim/não. É marcador de INTERFACE: por baixo ela se
      // comporta como maior_melhor com meta 100 e realizado 0 ou 100, então o
      // cálculo do farol não tem caso especial nenhum.
      goal_direction: "maior_melhor" | "menor_melhor" | "binaria"
      goal_entry_status: "aberta" | "aprovada" | "reprovada"
      absence_kind: "ferias" | "licenca" | "afastamento" | "atestado" | "falta"
      training_delivery: "auto_instrucional" | "turma" | "misto"
      // Só os status de FATO. `a_vencer`, `vencido` e `overdue` são derivados de
      // data e calculados na leitura (src/lib/training-schedule.ts): gravá-los
      // exigiria um job para mantê-los verdadeiros, e job atrasado vira
      // relatório mentiroso.
      training_enrollment_status:
        | "nao_iniciado" | "em_andamento" | "aguardando_correcao" | "concluido"
        | "reprovado" | "isento" | "cancelado" | "nao_aplicavel" | "no_show"
      training_enrollment_origin:
        | "regra" | "manual" | "turma" | "importado" | "recertificacao" | "trilha"
      training_session_status: "planejada" | "liberada" | "em_andamento" | "concluida" | "cancelada"
      training_session_mode: "presencial" | "online"
      training_material_kind: "video_upload" | "video_url" | "arquivo" | "link" | "texto"
      training_question_kind:
        | "multipla_escolha" | "multipla_selecao" | "verdadeiro_falso" | "dissertativa"
      training_attempt_status: "em_andamento" | "aguardando_correcao" | "aprovado" | "reprovado"
      // `justificado` (estava afastado) não é falha de ninguém e sai do
      // denominador da aderência; `ausente` é o no-show de verdade
      training_attendance_status: "presente" | "ausente" | "justificado"
      rv_reducer_source: "absence" | "sanction"
      infraction_severity: "leve" | "media" | "grave"
      punicao_status: "rascunho" | "pendente" | "aprovada" | "reprovada" | "cancelada"
      absenteismo_status: "aberto" | "pendente" | "aprovado" | "reprovado" | "cancelado"
      ferias_status: "solicitada" | "aprovada" | "reprovada" | "efetivada" | "reagendada" | "cancelada"
      chat_channel_kind: "dm" | "grupo"
      chat_member_role: "dono" | "membro"
      chat_user_status: "disponivel" | "ocupado" | "ausente"
      feedback_type: "reconhecimento" | "construtivo" | "neutro"
      feedback_visibility: "compartilhado" | "privado"
      feedback_channel: "presencial" | "reuniao_1a1" | "videochamada" | "mensagem" | "outro"
      pdi_action_status: "pendente" | "em_andamento" | "conclusao_solicitada" | "concluida" | "cancelada"
      checklist_visibility: "todos" | "usuarios" | "cargos" | "areas"
      checklist_item_type: "conformidade" | "sim_nao" | "texto" | "numero" | "selecao" | "nota"
      checklist_frequency: "unica" | "diaria" | "semanal" | "mensal" | "anual"
      checklist_run_status: "em_andamento" | "concluida"
      checklist_task_status: "pendente" | "em_andamento" | "concluida" | "cancelada"
      area_goal_kind: "ic" | "iv"
      area_consolidation: "soma" | "media" | "manual" | "razao"
      sugestao_status: "nova" | "em_analise" | "planejada" | "em_desenvolvimento" | "entregue" | "recusada" | "duplicada"
      meeting_status: "scheduled" | "in_progress" | "done" | "cancelled"
      meeting_occurrence_status: "in_progress" | "finished" | "cancelled"
      // `team_lead` é o perfil "Gestor": vê os dados da própria equipe (cadeia
      // inteira abaixo dele), sem os poderes de empresa inteira do "Gerencial"
      // (`manager`). A ordem aqui espelha a hierarquia do enum no banco.
      member_role: "owner" | "admin" | "manager" | "team_lead" | "hr" | "member"
      planner_progress: "not_started" | "in_progress" | "done"
      planner_recurrence: "none" | "daily" | "weekly" | "monthly"
      participant_response: "invited" | "accepted" | "declined" | "tentative"
      priority_level: "low" | "medium" | "high" | "urgent"
      ticket_category:
        | "ti"
        | "servicos_gerais"
        | "facilities"
        | "rh"
        | "financeiro"
        | "outros"
      ticket_status:
        | "open"
        | "in_progress"
        | "waiting"
        | "resolved"
        | "closed"
        | "cancelled"
      ticket_sla_unit: "horas" | "dias_corridos" | "dias_uteis"
      tenant_status: "active" | "suspended" | "inactive"
      unit_kind: "matriz" | "filial"
      unit_module_state: "on" | "locked" | "hidden"
      gender_type: "masculino" | "feminino" | "outro" | "nao_informado"
      meeting_periodicity:
        | "diaria"
        | "semanal"
        | "quinzenal"
        | "mensal"
        | "bimestral"
        | "trimestral"
        | "semestral"
        | "anual"
        | "sob_demanda"
      // A camada da pirâmide de Heinrich que o tipo de relato alimenta.
      // `positivo` (comportamento seguro) fica FORA da pirâmide de propósito:
      // ela conta falha, e o comportamento seguro é card à parte no painel.
      seg_relato_natureza: "desvio" | "incidente" | "positivo"
      // `improcedente` e `duplicado` existem para a estatística não mentir: o
      // mesmo buraco relatado por cinco pessoas não pode virar cinco desvios
      // na base da pirâmide.
      seg_relato_status: "aberto" | "triado" | "tratado" | "improcedente" | "duplicado"
      // FAI primeiros socorros; MTI com médico, sem afastar; MDI com médico e
      // restrição; LTI com afastamento; SIF grave ou fatal. Fixo de propósito:
      // a pirâmide empilha severidade, e severidade renomeada por cliente não
      // empilha.
      seg_acidente_class: "incidente_grave" | "fai" | "mti" | "mdi" | "lti" | "sif"
      // severidade responde "quão grave"; tipo responde "onde a empresa entra"
      seg_acidente_tipo: "tipico" | "trajeto"
      seg_blitz_resposta: "sim" | "nao" | "na"
      seg_veiculo_propriedade: "proprio" | "empresa"
      seg_acidente_status: "aberto" | "encerrado"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type PublicSchema = Database["public"]

export type Tables<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Row"]
export type TablesInsert<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Insert"]
export type TablesUpdate<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Update"]
export type Enums<T extends keyof PublicSchema["Enums"]> =
  PublicSchema["Enums"][T]

/**
 * O que o SERVICE ROLE lê de `profiles`: o mesmo `Database`, com `email` de
 * volta no Row. Existe só para `createServiceClient()` (src/lib/supabase/admin.ts):
 * o servidor manda convite de reunião, comunicado e aviso de absenteísmo, e lê o
 * endereço depois de checar a permissão. A sessão do usuário continua com o
 * `Database` sem `email`, para um `.select("email")` com ela quebrar na
 * compilação. CPF e telefone não entram: nenhum código do servidor os lê pelo
 * service role, e quem precisa vai pelas RPCs com guarda.
 */
type PerfisDoServico = Omit<PublicSchema["Tables"]["profiles"], "Row"> & {
  Row: PublicSchema["Tables"]["profiles"]["Row"] & { email: string | null }
}
export type DatabaseServico = Omit<Database, "public"> & {
  public: Omit<PublicSchema, "Tables"> & {
    Tables: Omit<PublicSchema["Tables"], "profiles"> & { profiles: PerfisDoServico }
  }
}
