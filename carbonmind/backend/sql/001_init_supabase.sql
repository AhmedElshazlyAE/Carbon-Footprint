-- ============================================================================
-- CarbonMind D6 Persistence Schema (Supabase PostgreSQL)
-- Run in Supabase SQL Editor once you create your free Supabase project.
-- Also create a private Storage bucket named `room-audits`.
-- ============================================================================

create table if not exists public.audits (
  audit_id                text primary key,
  filename                text not null,
  image_storage_path      text,
  image_width             integer not null default 0,
  image_height            integer not null default 0,
  detector_backend        text not null default 'tf_fusion',
  grid_region             text not null default 'EGY',
  grid_factor_kg_per_kwh  double precision not null default 0.45,
  workdays_per_year       integer not null default 250,
  status                  text not null default 'detected',
  detections_json         jsonb not null default '[]'::jsonb,
  verified_items_json     jsonb not null default '[]'::jsonb,
  lighting_json           jsonb,
  recommendations_json    jsonb not null default '[]'::jsonb,
  calculation_json        jsonb,
  action_plan_json        jsonb,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

create index if not exists idx_audits_created_at on public.audits (created_at desc);
create index if not exists idx_audits_status on public.audits (status);

create table if not exists public.human_feedback_log (
  id                      bigserial primary key,
  audit_id                text not null references public.audits(audit_id) on delete cascade,
  detection_group_id      text not null,
  class_key               text not null,
  decision                text not null, -- 'confirmed' | 'rejected' | 'qty_adjusted' | 'hours_adjusted'
  previous_qty            integer,
  verified_qty            integer,
  confidence              double precision,
  created_at              timestamptz not null default now()
);

create index if not exists idx_feedback_audit_id on public.human_feedback_log (audit_id);

create table if not exists public.audit_chat_messages (
  id                      bigserial primary key,
  audit_id                text not null references public.audits(audit_id) on delete cascade,
  role                    text not null check (role in ('user', 'assistant')),
  content                 text not null,
  model_used              text,
  created_at              timestamptz not null default now()
);

create index if not exists idx_chat_audit_id on public.audit_chat_messages (audit_id, created_at asc);
