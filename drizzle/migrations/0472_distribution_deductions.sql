create table public.distribution_deductions (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.distribution_batches(id) on delete cascade,
  kind text not null check (kind in ('harmonious_fee','k1_fee','carry','legal','other')),
  label text not null,
  amount_cents bigint not null check (amount_cents >= 0),
  paid_on date,
  note text,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index distribution_deductions_batch_idx on public.distribution_deductions(batch_id);
alter table public.distribution_deductions enable row level security;
insert into public.distribution_deductions (batch_id, kind, label, amount_cents, paid_on, note)
select id, 'harmonious_fee', 'Harmonious distribution fee', coalesce(harmonious_fee_cents,0), fee_paid_on, fee_note
from public.distribution_batches where coalesce(harmonious_fee_cents,0) > 0;