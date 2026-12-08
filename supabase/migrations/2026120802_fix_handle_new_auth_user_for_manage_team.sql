CREATE OR REPLACE FUNCTION private.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_empresa_id uuid;
  v_invited_empresa text;
  v_role text;
  v_owner_name text;
  v_cargo text;
  v_client_comp_id uuid;
BEGIN
  v_invited_empresa := nullif(trim(coalesce(new.raw_app_meta_data ->> 'empresa_id', '')), '');

  IF v_invited_empresa IS NULL THEN
    RETURN new;
  END IF;

  v_owner_name := coalesce(
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'owner_name', '')), ''),
    split_part(coalesce(new.email, 'usuario'), '@', 1)
  );

  v_empresa_id := v_invited_empresa::uuid;
  v_role := CASE
    WHEN (new.raw_app_meta_data ->> 'role') IN ('admin', 'operador', 'cliente')
      THEN (new.raw_app_meta_data ->> 'role')
    ELSE 'operador'
  END;
  v_cargo := coalesce(
    nullif(trim(coalesce(new.raw_app_meta_data ->> 'cargo', '')), ''),
    CASE WHEN v_role = 'operador' THEN 'Operador de Produção' ELSE 'Administrador' END
  );
  v_client_comp_id := nullif(trim(coalesce(new.raw_app_meta_data ->> 'cliente_empresa_id', '')), '')::uuid;

  INSERT INTO public.perfis (
    id, empresa_id, nome, email, role, cargo, cliente_empresa_id, created_by, updated_by
  )
  VALUES (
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
  ON CONFLICT (id) DO NOTHING;

  RETURN new;
END;
$$;
