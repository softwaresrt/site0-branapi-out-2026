-- ============================================================================
-- BRANAPI GESTÃO — clientes, projetos, desenvolvedores, ordens de serviço e
-- financeiro. Rode inteiro no Supabase > SQL Editor. É idempotente.
-- Acesso: somente admins (tabela gestao_admins ou cloud_admins).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. ADMINS -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gestao_admins (
    user_id    UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.gestao_admins ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "gestao admin le a propria linha" ON public.gestao_admins;
CREATE POLICY "gestao admin le a propria linha" ON public.gestao_admins
    FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.is_gestao_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.gestao_admins WHERE user_id = auth.uid()) THEN
        RETURN TRUE;
    END IF;
    IF to_regclass('public.cloud_admins') IS NOT NULL THEN
        RETURN EXISTS (SELECT 1 FROM public.cloud_admins WHERE user_id = auth.uid());
    END IF;
    RETURN FALSE;
END;
$$;
REVOKE ALL ON FUNCTION public.is_gestao_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_gestao_admin() TO anon, authenticated;

-- 2. CLIENTES -----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gestao_clientes (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nome        VARCHAR(160) NOT NULL,
    empresa     VARCHAR(160),
    email       VARCHAR(160),
    telefone    VARCHAR(40),
    documento   VARCHAR(40),
    cidade      VARCHAR(120),
    observacoes TEXT,
    status      VARCHAR(16) NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo','inativo')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. DESENVOLVEDORES ----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gestao_desenvolvedores (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nome           VARCHAR(160) NOT NULL,
    email          VARCHAR(160),
    telefone       VARCHAR(40),
    especialidade  VARCHAR(120),
    custo_hora     NUMERIC(12,2) CHECK (custo_hora IS NULL OR custo_hora >= 0),
    margem_percent NUMERIC(6,2) NOT NULL DEFAULT 50 CHECK (margem_percent >= 0),
    pix            VARCHAR(160),
    ativo          BOOLEAN NOT NULL DEFAULT TRUE,
    observacoes    TEXT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. PROJETOS -----------------------------------------------------------------
-- status: futuro (aguardando início) | em_andamento | pausado | finalizado | encerrado (cancelado)
-- tipo:   projeto | upgrade | recorrente | sistema_pronto
CREATE TABLE IF NOT EXISTS public.gestao_projetos (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cliente_id       UUID NOT NULL REFERENCES public.gestao_clientes(id) ON DELETE RESTRICT,
    projeto_pai_id   UUID REFERENCES public.gestao_projetos(id) ON DELETE SET NULL,
    nome             VARCHAR(200) NOT NULL,
    descricao        TEXT,
    tipo             VARCHAR(20) NOT NULL DEFAULT 'projeto' CHECK (tipo IN ('projeto','upgrade','recorrente','sistema_pronto')),
    status           VARCHAR(20) NOT NULL DEFAULT 'em_andamento' CHECK (status IN ('futuro','em_andamento','pausado','finalizado','encerrado')),
    data_inicio      DATE,
    data_previsao    DATE,
    data_conclusao   DATE,
    valor_total      NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (valor_total >= 0),
    valor_mensal     NUMERIC(14,2) CHECK (valor_mensal IS NULL OR valor_mensal >= 0),
    custo_previsto   NUMERIC(14,2) CHECK (custo_previsto IS NULL OR custo_previsto >= 0),
    forma_pagamento  VARCHAR(200),
    observacoes      TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (projeto_pai_id IS NULL OR projeto_pai_id <> id)
);
CREATE INDEX IF NOT EXISTS idx_gestao_projetos_cliente ON public.gestao_projetos(cliente_id);
CREATE INDEX IF NOT EXISTS idx_gestao_projetos_status ON public.gestao_projetos(status);

-- 5. EQUIPE DO PROJETO (atribuição de desenvolvedores) -----------------------
CREATE TABLE IF NOT EXISTS public.gestao_projeto_devs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    projeto_id      UUID NOT NULL REFERENCES public.gestao_projetos(id) ON DELETE CASCADE,
    desenvolvedor_id UUID NOT NULL REFERENCES public.gestao_desenvolvedores(id) ON DELETE RESTRICT,
    papel           VARCHAR(120),
    custo_hora      NUMERIC(12,2) CHECK (custo_hora IS NULL OR custo_hora >= 0),   -- vazio = usa o do desenvolvedor
    margem_percent  NUMERIC(6,2)  CHECK (margem_percent IS NULL OR margem_percent >= 0),
    horas_previstas NUMERIC(10,2) CHECK (horas_previstas IS NULL OR horas_previstas >= 0),
    data_inicio     DATE,
    data_fim        DATE,
    ativo           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_gestao_pdevs_projeto ON public.gestao_projeto_devs(projeto_id);
CREATE INDEX IF NOT EXISTS idx_gestao_pdevs_dev ON public.gestao_projeto_devs(desenvolvedor_id);

-- 6. LANÇAMENTOS FINANCEIROS --------------------------------------------------
-- tipo: receita | despesa      status: pendente | pago | cancelado (atrasado = pendente vencido)
CREATE TABLE IF NOT EXISTS public.gestao_lancamentos (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tipo            VARCHAR(10) NOT NULL DEFAULT 'receita' CHECK (tipo IN ('receita','despesa')),
    projeto_id      UUID REFERENCES public.gestao_projetos(id) ON DELETE CASCADE,
    cliente_id      UUID REFERENCES public.gestao_clientes(id) ON DELETE SET NULL,
    desenvolvedor_id UUID REFERENCES public.gestao_desenvolvedores(id) ON DELETE SET NULL,
    descricao       VARCHAR(240) NOT NULL,
    categoria       VARCHAR(40) NOT NULL DEFAULT 'parcela',
    parcela_num     INT,
    parcela_total   INT,
    valor           NUMERIC(14,2) NOT NULL CHECK (valor >= 0),
    vencimento      DATE NOT NULL,
    data_pagamento  DATE,
    status          VARCHAR(12) NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','pago','cancelado')),
    forma           VARCHAR(40),
    observacoes     TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_gestao_lanc_venc ON public.gestao_lancamentos(vencimento);
CREATE INDEX IF NOT EXISTS idx_gestao_lanc_projeto ON public.gestao_lancamentos(projeto_id);
CREATE INDEX IF NOT EXISTS idx_gestao_lanc_cliente ON public.gestao_lancamentos(cliente_id);

-- Preenche cliente_id a partir do projeto e data de pagamento ao marcar como pago
CREATE OR REPLACE FUNCTION public.gestao_lancamento_defaults()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.projeto_id IS NOT NULL AND NEW.cliente_id IS NULL THEN
        SELECT cliente_id INTO NEW.cliente_id FROM public.gestao_projetos WHERE id = NEW.projeto_id;
    END IF;
    IF NEW.status = 'pago' AND NEW.data_pagamento IS NULL THEN
        NEW.data_pagamento := CURRENT_DATE;
    ELSIF NEW.status <> 'pago' THEN
        NEW.data_pagamento := NULL;
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_gestao_lancamento_defaults ON public.gestao_lancamentos;
CREATE TRIGGER trg_gestao_lancamento_defaults
BEFORE INSERT OR UPDATE ON public.gestao_lancamentos
FOR EACH ROW EXECUTE FUNCTION public.gestao_lancamento_defaults();

-- 7. ORDENS DE SERVIÇO --------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.gestao_os_numero_seq START 1001;
CREATE TABLE IF NOT EXISTS public.gestao_ordens_servico (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    numero        INT NOT NULL UNIQUE DEFAULT nextval('public.gestao_os_numero_seq'),
    projeto_id    UUID REFERENCES public.gestao_projetos(id) ON DELETE SET NULL,
    cliente_id    UUID REFERENCES public.gestao_clientes(id) ON DELETE SET NULL,
    titulo        VARCHAR(200) NOT NULL,
    descricao     TEXT,
    modo          VARCHAR(10) NOT NULL DEFAULT 'venda' CHECK (modo IN ('custo','venda')),
    status        VARCHAR(12) NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho','emitida','aprovada','faturada','cancelada')),
    data_emissao  DATE NOT NULL DEFAULT CURRENT_DATE,
    validade      DATE,
    desconto      NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (desconto >= 0),
    total         NUMERIC(14,2) NOT NULL DEFAULT 0,
    observacoes   TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER SEQUENCE public.gestao_os_numero_seq OWNED BY public.gestao_ordens_servico.numero;

CREATE TABLE IF NOT EXISTS public.gestao_os_itens (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    os_id            UUID NOT NULL REFERENCES public.gestao_ordens_servico(id) ON DELETE CASCADE,
    desenvolvedor_id UUID REFERENCES public.gestao_desenvolvedores(id) ON DELETE SET NULL,
    descricao        VARCHAR(240) NOT NULL,
    horas            NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (horas >= 0),
    custo_hora       NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (custo_hora >= 0),
    valor_hora       NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (valor_hora >= 0),  -- valor cobrado (custo ou venda)
    subtotal         NUMERIC(14,2) GENERATED ALWAYS AS (ROUND(horas * valor_hora, 2)) STORED,
    ordem            INT NOT NULL DEFAULT 0,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_gestao_os_itens_os ON public.gestao_os_itens(os_id);

-- Total da OS sempre recalculado no banco
CREATE OR REPLACE FUNCTION public.gestao_os_recalcular(p_os UUID)
RETURNS VOID LANGUAGE sql AS $$
    UPDATE public.gestao_ordens_servico o
       SET total = GREATEST(COALESCE((SELECT SUM(subtotal) FROM public.gestao_os_itens WHERE os_id = p_os), 0) - o.desconto, 0)
     WHERE o.id = p_os;
$$;
CREATE OR REPLACE FUNCTION public.gestao_os_itens_after()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    PERFORM public.gestao_os_recalcular(COALESCE(NEW.os_id, OLD.os_id));
    IF TG_OP = 'UPDATE' AND NEW.os_id <> OLD.os_id THEN
        PERFORM public.gestao_os_recalcular(OLD.os_id);
    END IF;
    RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS trg_gestao_os_itens_after ON public.gestao_os_itens;
CREATE TRIGGER trg_gestao_os_itens_after
AFTER INSERT OR UPDATE OR DELETE ON public.gestao_os_itens
FOR EACH ROW EXECUTE FUNCTION public.gestao_os_itens_after();

CREATE OR REPLACE FUNCTION public.gestao_os_desconto()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    NEW.total := GREATEST(COALESCE((SELECT SUM(subtotal) FROM public.gestao_os_itens WHERE os_id = NEW.id), 0) - NEW.desconto, 0);
    IF NEW.projeto_id IS NOT NULL AND NEW.cliente_id IS NULL THEN
        SELECT cliente_id INTO NEW.cliente_id FROM public.gestao_projetos WHERE id = NEW.projeto_id;
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_gestao_os_desconto ON public.gestao_ordens_servico;
CREATE TRIGGER trg_gestao_os_desconto
BEFORE INSERT OR UPDATE OF desconto, projeto_id, cliente_id ON public.gestao_ordens_servico
FOR EACH ROW EXECUTE FUNCTION public.gestao_os_desconto();

-- 8. ARQUIVOS (escopos em PDF etc.) ------------------------------------------
CREATE TABLE IF NOT EXISTS public.gestao_arquivos (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    projeto_id  UUID NOT NULL REFERENCES public.gestao_projetos(id) ON DELETE CASCADE,
    nome        VARCHAR(240) NOT NULL,
    caminho     VARCHAR(400) NOT NULL UNIQUE,
    tamanho     BIGINT,
    mime        VARCHAR(120),
    categoria   VARCHAR(40) NOT NULL DEFAULT 'escopo',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_gestao_arquivos_projeto ON public.gestao_arquivos(projeto_id);

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('gestao-arquivos', 'gestao-arquivos', FALSE, 52428800,
        ARRAY['application/pdf','image/png','image/jpeg','image/webp',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/msword','application/zip','text/plain'])
ON CONFLICT (id) DO UPDATE SET public = FALSE, file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "gestao admin arquivos select" ON storage.objects;
CREATE POLICY "gestao admin arquivos select" ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id = 'gestao-arquivos' AND public.is_gestao_admin());
DROP POLICY IF EXISTS "gestao admin arquivos insert" ON storage.objects;
CREATE POLICY "gestao admin arquivos insert" ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'gestao-arquivos' AND public.is_gestao_admin());
DROP POLICY IF EXISTS "gestao admin arquivos update" ON storage.objects;
CREATE POLICY "gestao admin arquivos update" ON storage.objects FOR UPDATE TO authenticated
    USING (bucket_id = 'gestao-arquivos' AND public.is_gestao_admin());
DROP POLICY IF EXISTS "gestao admin arquivos delete" ON storage.objects;
CREATE POLICY "gestao admin arquivos delete" ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'gestao-arquivos' AND public.is_gestao_admin());

-- 9. UPDATED_AT + RLS (somente admins) ---------------------------------------
DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['gestao_clientes','gestao_desenvolvedores','gestao_projetos','gestao_projeto_devs',
                             'gestao_lancamentos','gestao_ordens_servico'] LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%1$s_updated_at ON public.%1$I', t);
        EXECUTE format('CREATE TRIGGER trg_%1$s_updated_at BEFORE UPDATE ON public.%1$I
                        FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at()', t);
    END LOOP;

    FOREACH t IN ARRAY ARRAY['gestao_clientes','gestao_desenvolvedores','gestao_projetos','gestao_projeto_devs',
                             'gestao_lancamentos','gestao_ordens_servico','gestao_os_itens','gestao_arquivos'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
        EXECUTE format('DROP POLICY IF EXISTS "gestao admin total" ON public.%I', t);
        EXECUTE format('CREATE POLICY "gestao admin total" ON public.%I FOR ALL TO authenticated
                        USING (public.is_gestao_admin()) WITH CHECK (public.is_gestao_admin())', t);
    END LOOP;
END $$;
GRANT USAGE ON SEQUENCE public.gestao_os_numero_seq TO authenticated;

-- 10. VISÃO-RESUMO DOS PROJETOS (respeita o RLS de quem consulta) -------------
DROP VIEW IF EXISTS public.gestao_projetos_resumo;
CREATE VIEW public.gestao_projetos_resumo WITH (security_invoker = true) AS
SELECT p.id,
       COALESCE(SUM(l.valor) FILTER (WHERE l.tipo = 'receita' AND l.status = 'pago'), 0)      AS recebido,
       COALESCE(SUM(l.valor) FILTER (WHERE l.tipo = 'receita' AND l.status = 'pendente'), 0)  AS a_receber,
       COALESCE(SUM(l.valor) FILTER (WHERE l.tipo = 'receita' AND l.status = 'pendente'
                                       AND l.vencimento < CURRENT_DATE), 0)                     AS em_atraso,
       COALESCE(SUM(l.valor) FILTER (WHERE l.tipo = 'despesa' AND l.status <> 'cancelado'), 0) AS despesas,
       MIN(l.vencimento) FILTER (WHERE l.tipo = 'receita' AND l.status = 'pendente')          AS proximo_vencimento
  FROM public.gestao_projetos p
  LEFT JOIN public.gestao_lancamentos l ON l.projeto_id = p.id
 GROUP BY p.id;
REVOKE ALL ON public.gestao_projetos_resumo FROM anon;
GRANT SELECT ON public.gestao_projetos_resumo TO authenticated;

NOTIFY pgrst, 'reload schema';

-- 11. CRM (funil de oportunidades) -------------------------------------------
-- etapa: lead | contato | proposta | negociacao | ganho | perdido
CREATE TABLE IF NOT EXISTS public.gestao_oportunidades (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    titulo           VARCHAR(200) NOT NULL,
    cliente_id       UUID REFERENCES public.gestao_clientes(id) ON DELETE SET NULL,
    contato_nome     VARCHAR(160),
    contato_email    VARCHAR(160),
    contato_telefone VARCHAR(40),
    origem           VARCHAR(60),
    etapa            VARCHAR(16) NOT NULL DEFAULT 'lead' CHECK (etapa IN ('lead','contato','proposta','negociacao','ganho','perdido')),
    valor_estimado   NUMERIC(14,2) CHECK (valor_estimado IS NULL OR valor_estimado >= 0),
    probabilidade    INT CHECK (probabilidade IS NULL OR probabilidade BETWEEN 0 AND 100),
    proximo_contato  DATE,
    projeto_id       UUID REFERENCES public.gestao_projetos(id) ON DELETE SET NULL,
    motivo_perda     VARCHAR(240),
    observacoes      TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.gestao_oportunidades ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gestao_oportunidades FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.gestao_oportunidades TO authenticated;
DROP POLICY IF EXISTS "gestao admin total" ON public.gestao_oportunidades;
CREATE POLICY "gestao admin total" ON public.gestao_oportunidades FOR ALL TO authenticated
    USING (public.is_gestao_admin()) WITH CHECK (public.is_gestao_admin());
DROP TRIGGER IF EXISTS trg_gestao_oportunidades_updated_at ON public.gestao_oportunidades;
CREATE TRIGGER trg_gestao_oportunidades_updated_at BEFORE UPDATE ON public.gestao_oportunidades
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

NOTIFY pgrst, 'reload schema';
