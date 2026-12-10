create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create or replace function private.classify_mobile_register_cash_payment_impl(
  p_amount numeric,
  p_request_id uuid,
  p_note text default ''
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  student_id text;
  student_school_id text;
  student_class_id text;
  payment_id text;
  clean_note text;
  saved_payment public.pembayaran%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in is required.' using errcode = '42501';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Payment amount must be positive.' using errcode = '22023';
  end if;

  if p_request_id is null then
    raise exception 'A payment request id is required.' using errcode = '22023';
  end if;

  select student.id, student.school_id
  into student_id, student_school_id
  from public.pengguna as student
  where student.auth_uid = (select auth.uid())::text
    and lower(student.role) in ('siswa', 'student')
    and student.status = 'active'
  order by student.school_id, student.id
  limit 1;

  if student_id is null then
    raise exception 'No active student profile is linked to this sign-in.' using errcode = 'P0001';
  end if;

  select class.id
  into student_class_id
  from public.pengguna_kelas as membership
  join public.kelas as class
    on class.school_id = membership.school_id
   and class.id = membership.kelas_id
   and class.status = 'active'
  where membership.school_id = student_school_id
    and membership.pengguna_id = student_id
    and membership.peran = 'siswa'
    and membership.is_primary
  order by class.nama_kelas
  limit 1;

  if student_class_id is null then
    raise exception 'An active class is required to pay class cash.' using errcode = 'P0001';
  end if;

  payment_id := 'mobile-kas-' || student_id || '-' || p_request_id::text;
  clean_note := left(btrim(coalesce(p_note, '')), 500);

  select payment.*
  into saved_payment
  from public.pembayaran as payment
  where payment.school_id = student_school_id
    and payment.id = payment_id;

  if not found then
    insert into public.pembayaran (
      school_id,
      id,
      siswa_id,
      kelas_id,
      jenis_pembayaran,
      jumlah,
      tanggal_bayar,
      status,
      recorded_by,
      catatan,
      created_at,
      updated_at,
      data_tambahan
    ) values (
      student_school_id,
      payment_id,
      student_id,
      student_class_id,
      'Uang Kas',
      p_amount,
      now(),
      'lunas',
      student_id,
      coalesce(nullif(clean_note, ''), 'Bayar Uang Kas Kelas'),
      now(),
      now(),
      jsonb_build_object(
        'source', 'classify_mobile',
        'request_id', p_request_id::text,
        'payment_type', 'Uang Kas'
      )
    )
    on conflict do nothing;

    select payment.*
    into saved_payment
    from public.pembayaran as payment
    where payment.school_id = student_school_id
      and payment.id = payment_id;
  end if;

  if saved_payment.id is null then
    raise exception 'The cash payment could not be saved.' using errcode = 'P0001';
  end if;

  if saved_payment.siswa_id <> student_id
    or saved_payment.jumlah <> p_amount
    or lower(btrim(saved_payment.status)) not in ('lunas', 'paid', 'settled')
    or lower(btrim(coalesce(saved_payment.jenis_pembayaran, ''))) not like '%kas'
  then
    raise exception 'The payment request id was already used for another payment.' using errcode = '22023';
  end if;

  return jsonb_build_object(
    'id', saved_payment.id,
    'title', coalesce(nullif(btrim(saved_payment.catatan), ''), 'Bayar Uang Kas'),
    'amount', saved_payment.jumlah,
    'date', coalesce(saved_payment.tanggal_bayar, saved_payment.created_at),
    'status', saved_payment.status,
    'paymentType', coalesce(saved_payment.jenis_pembayaran, ''),
    'note', coalesce(saved_payment.catatan, '')
  );
end;
$function$;

revoke all on function private.classify_mobile_register_cash_payment_impl(numeric, uuid, text) from public, anon;
grant execute on function private.classify_mobile_register_cash_payment_impl(numeric, uuid, text) to authenticated;

create or replace function public.classify_mobile_register_cash_payment(
  p_amount numeric,
  p_request_id uuid,
  p_note text default ''
)
returns jsonb
language sql
volatile
security invoker
set search_path = ''
as $function$
  select private.classify_mobile_register_cash_payment_impl(p_amount, p_request_id, p_note);
$function$;

revoke all on function public.classify_mobile_register_cash_payment(numeric, uuid, text) from public, anon;
grant execute on function public.classify_mobile_register_cash_payment(numeric, uuid, text) to authenticated;
