-- Preserve each installed transaction body, including secure production changes.
do $migration$
declare
  signature regprocedure;
  original_body text;
  definition text;
  guarded_body text;
  body_start integer;
  guard constant text := $guard$
  if auth.uid() is null
    or not coalesce(public.dashboard_current_role() in ('admin', 'principal', 'register', 'support_staff'), false)
  then
    raise insufficient_privilege using message = 'Token Store transaction access denied.';
  end if;
$guard$;
begin
  foreach signature in array array[
    'public.redeem_store_purchase_tx(bigint,bigint,text,text,text,text,jsonb,text,text,text,text)'::regprocedure,
    'public.reverse_store_purchase_tx(bigint,text,text,text,text)'::regprocedure
  ] loop
    select p.prosrc, pg_get_functiondef(p.oid)
    into strict original_body, definition
    from pg_proc p
    join pg_language l on l.oid = p.prolang
    where p.oid = signature and p.prosecdef and l.lanname = 'plpgsql';

    guarded_body := regexp_replace(
      original_body,
      '(^[[:blank:]]*begin[[:blank:]\r]*$)',
      '\1' || guard,
      'in'
    );
    body_start := strpos(definition, original_body);
    if guarded_body = original_body or body_start = 0 then
      raise exception 'Cannot safely add the Token Store authorization guard to %', signature;
    end if;

    execute overlay(definition placing guarded_body from body_start for char_length(original_body));
  end loop;
end;
$migration$;
