CREATE TABLE IF NOT EXISTS leads (
  id BIGSERIAL PRIMARY KEY,
  submission_id UUID NOT NULL UNIQUE,
  phone_ciphertext TEXT NOT NULL,
  phone_iv TEXT NOT NULL,
  phone_tag TEXT NOT NULL,
  phone_hash TEXT NOT NULL,
  external_id TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN (
    'new', 'contacted', 'no_response', 'declined', 'scheduled',
    'attended', 'no_show', 'no_procedure', 'paid'
  )),
  version INTEGER NOT NULL DEFAULT 1,
  meta_consent BOOLEAN NOT NULL,
  contact_consent BOOLEAN NOT NULL,
  consent_version TEXT NOT NULL,
  consent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  source TEXT NOT NULL,
  angle TEXT NOT NULL,
  attribution JSONB NOT NULL DEFAULT '{}'::jsonb,
  fbp TEXT,
  fbc TEXT,
  event_source_url TEXT,
  telegram_chat_id TEXT,
  telegram_message_id TEXT,
  telegram_delivery_status TEXT NOT NULL DEFAULT 'pending' CHECK (telegram_delivery_status IN ('pending', 'sent', 'failed')),
  appointment_date DATE,
  appointment_time TIME,
  appointment_timezone TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS leads_phone_hash_idx ON leads(phone_hash);
CREATE INDEX IF NOT EXISTS leads_status_idx ON leads(status);
CREATE INDEX IF NOT EXISTS leads_ip_created_idx ON leads(ip_hash, created_at);

CREATE TABLE IF NOT EXISTS lead_transitions (
  id BIGSERIAL PRIMARY KEY,
  lead_id BIGINT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  actor_telegram_id TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS meta_events (
  id BIGSERIAL PRIMARY KEY,
  lead_id BIGINT REFERENCES leads(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL UNIQUE,
  event_name TEXT NOT NULL CHECK (event_name IN ('ViewContent', 'Lead', 'Schedule', 'Purchase')),
  event_time BIGINT NOT NULL,
  action_source TEXT NOT NULL,
  event_source_url TEXT,
  custom_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  delivery_status TEXT NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pending', 'sent', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_attempt_at TIMESTAMPTZ,
  last_error_code TEXT,
  meta_trace_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS meta_events_delivery_idx ON meta_events(delivery_status, created_at);

CREATE TABLE IF NOT EXISTS telegram_updates (
  update_id TEXT PRIMARY KEY,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS payments (
  id BIGSERIAL PRIMARY KEY,
  lead_id BIGINT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency CHAR(3) NOT NULL DEFAULT 'PLN',
  recipient_type TEXT NOT NULL DEFAULT 'salon' CHECK (recipient_type IN ('salon', 'controller', 'other')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled')),
  created_by_telegram_id TEXT NOT NULL,
  confirmed_by_telegram_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  confirmed_at TIMESTAMPTZ
);
