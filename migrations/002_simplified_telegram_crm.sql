ALTER TABLE leads
  DROP CONSTRAINT IF EXISTS leads_status_check,
  ADD CONSTRAINT leads_status_check CHECK (status IN (
    'new', 'contacted', 'no_response', 'declined', 'scheduled',
    'attended', 'no_show', 'cancelled', 'service_booked', 'no_service',
    'no_procedure', 'paid'
  ));
