-- ============================================================================
-- BRANAPI GESTÃO — usuários e permissões por menu. Rode DEPOIS de gestao.sql.
-- Idempotente.
--
-- Administrador total: quem está em gestao_admins ou cloud_admins (vê tudo).
-- Demais usuários: linha em gestao_usuarios com a lista de menus liberados:
--   dashboard, crm, projetos, clientes, devs, os, financeiro, usuarios
-- O RLS de cada tabela libera leitura/escrita conforme os menus do usuário.
-- Usuários são criados pela edge function gestao-usuarios (precisa da service role).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.gestao_usuarios (
    user_id            UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email              TEXT NOT NULL,
    nome               TEXT,
    permissoes         TEXT[] NOT NULL DEFAULT '{}',
    ativo              BOOLEAN NOT NULL DEFAULT TRUE,
    criado_pela_gestao BOOLEAN NOT NULL DEFAULT FALSE,
    criado_por         UUID,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT gestao_usuarios_perms_validas CHECK (
        permissoes <@ ARRAY['dashboard','crm','projetos','clientes','devs','os','financeiro','usuarios']::TEXT[])
);
DROP TRIGGER IF EXISTS trg_gestao_usuarios_updated_at ON public.gestao_usuarios;
CREATE TRIGGER trg_gestao_usuarios_updated_at BEFORE UPDATE ON public.gestao_usuarios
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Tem alguma destas permissões? (admin total sempre tem)
CREATE OR REPLACE FUNCTION public.gestao_tem_alguma(p_perms TEXT[])
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
    SELECT public.is_gestao_admin() OR EXISTS (
        SELECT 1 FROM public.gestao_usuarios
         WHERE user_id = auth.uid() AND ativo AND permissoes && p_perms);
$$;

-- Quais menus liberam leitura / escrita de cada tabela.
CREATE OR REPLACE FUNCTION public.gestao_pode(p_tabela TEXT, p_escrita BOOLEAN)
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE ps TEXT[];
BEGIN
    IF auth.uid() IS NULL THEN RETURN FALSE; END IF;
    IF public.is_gestao_admin() THEN RETURN TRUE; END IF;
    IF NOT p_escrita THEN
        ps := CASE p_tabela
            WHEN 'clientes'      THEN ARRAY['dashboard','crm','projetos','clientes','os','financeiro']
            WHEN 'projetos'      THEN ARRAY['dashboard','crm','projetos','clientes','devs','os','financeiro']
            WHEN 'lancamentos'   THEN ARRAY['dashboard','projetos','clientes','os','financeiro']
            WHEN 'equipe'        THEN ARRAY['dashboard','projetos','devs','os']
            WHEN 'devs'          THEN ARRAY['dashboard','projetos','devs','os','financeiro']
            WHEN 'os'            THEN ARRAY['projetos','os']
            WHEN 'arquivos'      THEN ARRAY['projetos']
            WHEN 'oportunidades' THEN ARRAY['crm','projetos']
            ELSE ARRAY[]::TEXT[] END;
    ELSE
        ps := CASE p_tabela
            WHEN 'clientes'      THEN ARRAY['clientes','crm']
            WHEN 'projetos'      THEN ARRAY['projetos','crm']
            WHEN 'lancamentos'   THEN ARRAY['financeiro','projetos','clientes','os']
            WHEN 'equipe'        THEN ARRAY['projetos']
            WHEN 'devs'          THEN ARRAY['devs']
            WHEN 'os'            THEN ARRAY['os','projetos']
            WHEN 'arquivos'      THEN ARRAY['projetos']
            WHEN 'oportunidades' THEN ARRAY['crm','projetos']
            ELSE ARRAY[]::TEXT[] END;
    END IF;
    RETURN public.gestao_tem_alguma(ps);
END;
$$;

-- O que o usuário logado pode ver (usado no login e no menu lateral).
CREATE OR REPLACE FUNCTION public.gestao_minhas_permissoes()
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
    SELECT jsonb_build_object(
        'admin', public.is_gestao_admin(),
        'nome', (SELECT nome FROM public.gestao_usuarios WHERE user_id = auth.uid()),
        'permissoes', COALESCE((SELECT to_jsonb(permissoes) FROM public.gestao_usuarios
                                 WHERE user_id = auth.uid() AND ativo), '[]'::jsonb));
$$;

-- Acesso à gestão = admin total ou ao menos um menu liberado.
CREATE OR REPLACE FUNCTION public.gestao_tem_acesso()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
    SELECT public.is_gestao_admin() OR EXISTS (
        SELECT 1 FROM public.gestao_usuarios
         WHERE user_id = auth.uid() AND ativo AND cardinality(permissoes) > 0);
$$;

-- Só a edge function (service role) usa: acha um usuário existente pelo e-mail.
CREATE OR REPLACE FUNCTION public.gestao_user_id_por_email(p_email TEXT)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth
AS $$
    SELECT id FROM auth.users WHERE lower(email) = lower(trim(p_email)) LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.gestao_tem_alguma(TEXT[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gestao_pode(TEXT, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gestao_minhas_permissoes() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gestao_tem_acesso() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gestao_user_id_por_email(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gestao_tem_alguma(TEXT[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.gestao_pode(TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.gestao_minhas_permissoes() TO authenticated;
GRANT EXECUTE ON FUNCTION public.gestao_tem_acesso() TO authenticated;
GRANT EXECUTE ON FUNCTION public.gestao_user_id_por_email(TEXT) TO service_role;

ALTER TABLE public.gestao_usuarios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gestao_usuarios FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.gestao_usuarios FROM authenticated;
GRANT SELECT ON public.gestao_usuarios TO authenticated;
DROP POLICY IF EXISTS "gestao usuario le a propria linha" ON public.gestao_usuarios;
CREATE POLICY "gestao usuario le a propria linha" ON public.gestao_usuarios
    FOR SELECT TO authenticated
    USING (user_id = auth.uid() OR public.gestao_tem_alguma(ARRAY['usuarios']));

-- RLS das tabelas por permissão ----------------------------------------------
DO $$
DECLARE
    m TEXT[][] := ARRAY[
        ['gestao_clientes','clientes'], ['gestao_projetos','projetos'], ['gestao_lancamentos','lancamentos'],
        ['gestao_projeto_devs','equipe'], ['gestao_desenvolvedores','devs'], ['gestao_ordens_servico','os'],
        ['gestao_os_itens','os'], ['gestao_arquivos','arquivos'], ['gestao_oportunidades','oportunidades']];
    i INT; t TEXT; k TEXT;
BEGIN
    FOR i IN 1 .. array_length(m, 1) LOOP
        t := m[i][1]; k := m[i][2];
        EXECUTE format('DROP POLICY IF EXISTS "gestao admin total" ON public.%I', t);
        EXECUTE format('DROP POLICY IF EXISTS "gestao ler" ON public.%I', t);
        EXECUTE format('DROP POLICY IF EXISTS "gestao inserir" ON public.%I', t);
        EXECUTE format('DROP POLICY IF EXISTS "gestao alterar" ON public.%I', t);
        EXECUTE format('DROP POLICY IF EXISTS "gestao excluir" ON public.%I', t);
        EXECUTE format('CREATE POLICY "gestao ler" ON public.%I FOR SELECT TO authenticated USING (public.gestao_pode(%L, false))', t, k);
        EXECUTE format('CREATE POLICY "gestao inserir" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.gestao_pode(%L, true))', t, k);
        EXECUTE format('CREATE POLICY "gestao alterar" ON public.%I FOR UPDATE TO authenticated USING (public.gestao_pode(%L, true)) WITH CHECK (public.gestao_pode(%L, true))', t, k, k);
        EXECUTE format('CREATE POLICY "gestao excluir" ON public.%I FOR DELETE TO authenticated USING (public.gestao_pode(%L, true))', t, k);
    END LOOP;
END $$;

-- Arquivos de escopo (Storage): quem tem o menu Projetos.
DROP POLICY IF EXISTS "gestao admin arquivos select" ON storage.objects;
CREATE POLICY "gestao admin arquivos select" ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id = 'gestao-arquivos' AND public.gestao_pode('arquivos', false));
DROP POLICY IF EXISTS "gestao admin arquivos insert" ON storage.objects;
CREATE POLICY "gestao admin arquivos insert" ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'gestao-arquivos' AND public.gestao_pode('arquivos', true));
DROP POLICY IF EXISTS "gestao admin arquivos update" ON storage.objects;
CREATE POLICY "gestao admin arquivos update" ON storage.objects FOR UPDATE TO authenticated
    USING (bucket_id = 'gestao-arquivos' AND public.gestao_pode('arquivos', true));
DROP POLICY IF EXISTS "gestao admin arquivos delete" ON storage.objects;
CREATE POLICY "gestao admin arquivos delete" ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'gestao-arquivos' AND public.gestao_pode('arquivos', true));

NOTIFY pgrst, 'reload schema';
