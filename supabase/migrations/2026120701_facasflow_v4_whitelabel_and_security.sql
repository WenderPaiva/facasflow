-- ============================================================================
-- FacasFlow V4: White-label Company Identity, Single-Admin Signup Lock &
--               Strict PostgREST / RLS Hardening
-- ============================================================================

-- 1. Optional white-label columns on public.empresas (for Sidebar & Receipts)
alter table public.empresas
  add column if not exists cnpj text not null default '',
  add column if not exists telefone text not null default '',
  add column if not exists endereco text not null default '';

-- 2. Disable public self-registration in auth.users trigger (Single-Admin Lock)
create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_empresa_id uuid;
  v_invited_empresa text;
  v_role text;
  v_owner_name text;
  v_cargo text;
  v_client_comp_id uuid;
begin
  v_invited_empresa := nullif(trim(coalesce(new.raw_app_meta_data ->> 'empresa_id', '')), '');

  -- Only explicitly provisioned accounts (via service_role with app_metadata.empresa_id) are permitted.
  if v_invited_empresa is null then
    raise exception 'Cadastro público desabilitado. Acesso exclusivo ao administrador.';
  end if;

  v_owner_name := coalesce(
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'owner_name', '')), ''),
    split_part(coalesce(new.email, 'usuario'), '@', 1)
  );

  v_empresa_id := v_invited_empresa::uuid;
  v_role := case
    when (new.raw_app_meta_data ->> 'role') in ('admin', 'operador', 'cliente')
      then (new.raw_app_meta_data ->> 'role')
    else 'operador'
  end;
  v_cargo := coalesce(
    nullif(trim(coalesce(new.raw_app_meta_data ->> 'cargo', '')), ''),
    case when v_role = 'operador' then 'Operador de Produção' else 'Administrador' end
  );
  v_client_comp_id := nullif(trim(coalesce(new.raw_app_meta_data ->> 'cliente_empresa_id', '')), '')::uuid;

  insert into public.perfis (
    id, empresa_id, nome, email, role, cargo, cliente_empresa_id, created_by, updated_by
  )
  values (
    new.id,
    v_empresa_id,
    v_owner_name,
    lower(coalesce(new.email, '')),
    v_role,
    v_cargo,
    v_client_comp_id,
    new.id,
    new.id
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

-- 3. Allow authenticated company admin to update own profile & company settings
alter policy perfis_update_admin on public.perfis
  using (
    empresa_id = (select private.current_empresa_id())
    and (select private.current_user_role()) = 'admin'
  )
  with check (
    empresa_id = (select private.current_empresa_id())
    and (select private.current_user_role()) = 'admin'
  );

alter policy config_admin_all on public.configuracoes_empresa
  using (
    empresa_id = (select private.current_empresa_id())
    and (select private.current_user_role()) = 'admin'
  );

alter policy config_admin_insert on public.configuracoes_empresa
  with check (
    empresa_id = (select private.current_empresa_id())
    and (select private.current_user_role()) = 'admin'
  );

alter policy config_admin_update on public.configuracoes_empresa
  using (
    empresa_id = (select private.current_empresa_id())
    and (select private.current_user_role()) = 'admin'
  )
  with check (
    empresa_id = (select private.current_empresa_id())
    and (select private.current_user_role()) = 'admin'
  );

-- 4. Revoke all anonymous/public table, sequence, and routine access in schema public
revoke all on all tables in schema public from anon, public;
revoke all on all sequences in schema public from anon, public;
revoke all on all routines in schema public from anon, public;
alter default privileges in schema public revoke all on tables from anon, public;
alter default privileges in schema public revoke all on sequences from anon, public;
alter default privileges in schema public revoke all on routines from anon, public;

-- Lock down service-role RPC and preserve mover_faca_v2 for authenticated staff
revoke all on function public.aplicar_restauracao_empresa(uuid, uuid, jsonb) from authenticated;
grant execute on function public.aplicar_restauracao_empresa(uuid, uuid, jsonb) to service_role;
grant execute on function public.mover_faca_v2(uuid, text, text) to authenticated;
