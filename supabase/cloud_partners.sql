-- ============================================================================
-- PROGRAMA DE PARCEIROS: solicitação, indicações, comissões e saques
-- Rode DEPOIS de cloud_checkout.sql. Pode rodar de novo.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.cloud_partners (
    user_id    UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    code       VARCHAR(40) NOT NULL UNIQUE,
    name       VARCHAR(160) NOT NULL,
    email      VARCHAR(255),
    phone      VARCHAR(40) NOT NULL,
    instagram  VARCHAR(60) NOT NULL,
    company    VARCHAR(160),
    profile    VARCHAR(16) NOT NULL DEFAULT 'indicacao' CHECK (profile IN ('indicacao','representante','agencia')),
    about      VARCHAR(1000),
    pix_key    VARCHAR(77),
    commission_pct NUMERIC(4,1) NOT NULL DEFAULT 30 CHECK (commission_pct BETWEEN 0 AND 30),
    status     VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','suspended')),
    admin_note VARCHAR(500),                      -- motivo, visível ao parceiro
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS public.partner_leads (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    partner_id   UUID NOT NULL REFERENCES public.cloud_partners(user_id) ON DELETE CASCADE,
    client_name  VARCHAR(160) NOT NULL,
    client_phone VARCHAR(40) NOT NULL,
    kind         VARCHAR(16) NOT NULL CHECK (kind IN ('software','site','app','servidor','outro')),
    notes        VARCHAR(1000),
    margin_cents INT NOT NULL DEFAULT 0 CHECK (margin_cents BETWEEN 0 AND 100000000),
    price_cents  INT CHECK (price_cents BETWEEN 1 AND 1000000000),   -- valor da Branapi, sem a margem
    status       VARCHAR(12) NOT NULL DEFAULT 'new' CHECK (status IN ('new','contact','proposal','won','lost')),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS public.partner_commissions (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    partner_id   UUID NOT NULL REFERENCES public.cloud_partners(user_id) ON DELETE CASCADE,
    lead_id      UUID UNIQUE REFERENCES public.partner_leads(id) ON DELETE SET NULL,
    order_id     UUID UNIQUE REFERENCES public.cloud_orders(id) ON DELETE SET NULL,
    description  VARCHAR(200) NOT NULL,
    base_cents   INT NOT NULL,
    pct          NUMERIC(4,1) NOT NULL,
    margin_cents INT NOT NULL DEFAULT 0,
    amount_cents INT NOT NULL CHECK (amount_cents >= 0),
    status       VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','released','cancelled')),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    released_at  TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS public.partner_withdrawals (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    partner_id   UUID NOT NULL REFERENCES public.cloud_partners(user_id) ON DELETE CASCADE,
    amount_cents INT NOT NULL CHECK (amount_cents > 0),
    pix_key      VARCHAR(77) NOT NULL,
    status       VARCHAR(12) NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','paid','rejected')),
    admin_note   VARCHAR(500),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_partner_leads ON public.partner_leads (partner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_partner_commissions ON public.partner_commissions (partner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_partner_withdrawals ON public.partner_withdrawals (partner_id, created_at DESC);

DROP TRIGGER IF EXISTS trigger_cloud_partners_updated_at ON public.cloud_partners;
CREATE TRIGGER trigger_cloud_partners_updated_at BEFORE UPDATE ON public.cloud_partners
FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
DROP TRIGGER IF EXISTS trigger_partner_leads_updated_at ON public.partner_leads;
CREATE TRIGGER trigger_partner_leads_updated_at BEFORE UPDATE ON public.partner_leads
FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- O parceiro só LÊ o que é dele. Toda gravação passa pelas funções abaixo.
DO $$
DECLARE t TEXT; col TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['cloud_partners','partner_leads','partner_commissions','partner_withdrawals'] LOOP
    col := CASE t WHEN 'cloud_partners' THEN 'user_id' ELSE 'partner_id' END;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "parceiro le o que e dele" ON public.%I', t);
    EXECUTE format('CREATE POLICY "parceiro le o que e dele" ON public.%I FOR SELECT TO authenticated USING (%I = auth.uid() OR public.is_cloud_admin())', t, col);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
  END LOOP;
END $$;

-- PARCEIRO --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.partner_apply(p_name TEXT, p_phone TEXT, p_instagram TEXT, p_company TEXT, p_profile TEXT, p_about TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE u UUID := auth.uid(); st TEXT; nm TEXT := LEFT(trim(COALESCE(p_name, '')), 160); base TEXT; cod TEXT;
    ig TEXT := lower(regexp_replace(trim(COALESCE(p_instagram, '')), '^(https?://)?(www\.)?(instagram\.com/)?@?|[/?].*$', '', 'g'));
BEGIN
    IF u IS NULL THEN RAISE EXCEPTION 'Entre na sua conta.'; END IF;
    IF length(nm) < 3 THEN RAISE EXCEPTION 'Informe seu nome completo.'; END IF;
    IF length(regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g')) NOT BETWEEN 10 AND 13 THEN RAISE EXCEPTION 'Informe um WhatsApp com DDD.'; END IF;
    IF ig !~ '^[a-z0-9._]{2,30}$' THEN RAISE EXCEPTION 'Informe um @ do Instagram válido.'; END IF;
    IF p_profile NOT IN ('indicacao','representante','agencia') THEN RAISE EXCEPTION 'Escolha o tipo de parceiro.'; END IF;
    SELECT status INTO st FROM cloud_partners WHERE user_id = u FOR UPDATE;
    IF st IN ('pending','approved','suspended') THEN RAISE EXCEPTION 'Você já enviou sua solicitação.'; END IF;
    base := LEFT(COALESCE(NULLIF(trim(BOTH '-' FROM regexp_replace(lower(translate(nm, 'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ', 'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC')), '[^a-z0-9]+', '-', 'g')), ''), 'parceiro'), 24);
    LOOP
        cod := base || '-' || (100 + floor(random() * 9900))::INT;
        EXIT WHEN NOT EXISTS (SELECT 1 FROM cloud_partners WHERE code = cod);
    END LOOP;
    INSERT INTO cloud_partners (user_id, code, name, email, phone, instagram, company, profile, about)
    VALUES (u, cod, nm, (SELECT email FROM auth.users WHERE id = u), LEFT(trim(p_phone), 40), ig,
        NULLIF(LEFT(trim(COALESCE(p_company, '')), 160), ''), p_profile, NULLIF(LEFT(trim(COALESCE(p_about, '')), 1000), ''))
    ON CONFLICT (user_id) DO UPDATE SET name = EXCLUDED.name, phone = EXCLUDED.phone, instagram = EXCLUDED.instagram,
        company = EXCLUDED.company, profile = EXCLUDED.profile, about = EXCLUDED.about, status = 'pending', admin_note = NULL, created_at = NOW();
END $$;

CREATE OR REPLACE FUNCTION public.partner_ok()
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE u UUID;
BEGIN
    SELECT user_id INTO u FROM cloud_partners WHERE user_id = auth.uid() AND status = 'approved' FOR UPDATE;
    IF u IS NULL THEN RAISE EXCEPTION 'Seu cadastro de parceiro não está ativo.'; END IF;
    RETURN u;
END $$;

CREATE OR REPLACE FUNCTION public.partner_update(p_phone TEXT, p_company TEXT, p_pix TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
    IF length(regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g')) NOT BETWEEN 10 AND 13 THEN RAISE EXCEPTION 'Informe um WhatsApp com DDD.'; END IF;
    UPDATE cloud_partners SET phone = LEFT(trim(p_phone), 40), company = NULLIF(LEFT(trim(COALESCE(p_company, '')), 160), ''),
        pix_key = NULLIF(LEFT(trim(COALESCE(p_pix, '')), 77), '') WHERE user_id = partner_ok();
END $$;

CREATE OR REPLACE FUNCTION public.partner_lead_create(p_name TEXT, p_phone TEXT, p_kind TEXT, p_notes TEXT, p_margin INT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE u UUID := partner_ok(); lid UUID;
BEGIN
    IF length(trim(COALESCE(p_name, ''))) < 2 THEN RAISE EXCEPTION 'Informe o nome do cliente.'; END IF;
    IF length(regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g')) NOT BETWEEN 10 AND 13 THEN RAISE EXCEPTION 'Informe o WhatsApp do cliente com DDD.'; END IF;
    IF p_kind NOT IN ('software','site','app','servidor','outro') THEN RAISE EXCEPTION 'Escolha o que o cliente precisa.'; END IF;
    IF COALESCE(p_margin, 0) NOT BETWEEN 0 AND 100000000 THEN RAISE EXCEPTION 'Margem inválida.'; END IF;
    IF (SELECT count(*) FROM partner_leads WHERE partner_id = u AND created_at > NOW() - INTERVAL '1 day') >= 50 THEN
        RAISE EXCEPTION 'Limite de 50 indicações por dia atingido.';
    END IF;
    INSERT INTO partner_leads (partner_id, client_name, client_phone, kind, notes, margin_cents)
    VALUES (u, LEFT(trim(p_name), 160), LEFT(trim(p_phone), 40), p_kind, NULLIF(LEFT(trim(COALESCE(p_notes, '')), 1000), ''), COALESCE(p_margin, 0))
    RETURNING id INTO lid;
    RETURN lid;
END $$;

CREATE OR REPLACE FUNCTION public.partner_lead_margin(p_lead UUID, p_margin INT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE u UUID := partner_ok();
BEGIN
    IF p_margin IS NULL OR p_margin NOT BETWEEN 0 AND 100000000 THEN RAISE EXCEPTION 'Margem inválida.'; END IF;
    UPDATE partner_leads SET margin_cents = p_margin WHERE id = p_lead AND partner_id = u AND status NOT IN ('won','lost');
    IF NOT FOUND THEN RAISE EXCEPTION 'Esta indicação já foi encerrada.'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.partner_balance(p UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
    WITH c AS (SELECT COALESCE(sum(amount_cents) FILTER (WHERE status = 'pending'), 0) pend,
                      COALESCE(sum(amount_cents) FILTER (WHERE status = 'released'), 0) lib
                 FROM partner_commissions WHERE partner_id = p),
         w AS (SELECT COALESCE(sum(amount_cents) FILTER (WHERE status = 'requested'), 0) sol,
                      COALESCE(sum(amount_cents) FILTER (WHERE status = 'paid'), 0) pago
                 FROM partner_withdrawals WHERE partner_id = p)
    SELECT jsonb_build_object('pending', pend, 'available', lib - sol - pago, 'requested', sol, 'paid', pago, 'total', pend + lib) FROM c, w;
$$;

CREATE OR REPLACE FUNCTION public.partner_wallet()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT partner_balance(auth.uid()); $$;

CREATE OR REPLACE FUNCTION public.partner_withdraw(p_amount INT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE u UUID := partner_ok(); k TEXT; wid UUID;   -- partner_ok trava a linha: dois saques ao mesmo tempo não passam do saldo
BEGIN
    SELECT pix_key INTO k FROM cloud_partners WHERE user_id = u;
    IF k IS NULL THEN RAISE EXCEPTION 'Cadastre sua chave Pix no perfil antes de sacar.'; END IF;
    IF p_amount IS NULL OR p_amount < 1 THEN RAISE EXCEPTION 'Informe o valor do saque.'; END IF;
    IF p_amount > (partner_balance(u)->>'available')::BIGINT THEN RAISE EXCEPTION 'Valor maior que o saldo liberado.'; END IF;
    INSERT INTO partner_withdrawals (partner_id, amount_cents, pix_key) VALUES (u, p_amount, k) RETURNING id INTO wid;
    RETURN wid;
END $$;

-- EQUIPE ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_order_set(p_order UUID, p_status TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE o cloud_orders; p cloud_partners;
BEGIN
    IF NOT is_cloud_admin() THEN RAISE EXCEPTION 'Acesso restrito.'; END IF;
    IF p_status NOT IN ('paid','cancelled') THEN RAISE EXCEPTION 'Situação inválida.'; END IF;
    SELECT * INTO o FROM cloud_orders WHERE id = p_order FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Pedido não encontrado.'; END IF;
    IF o.status = p_status THEN RETURN; END IF;
    UPDATE cloud_orders SET status = p_status, paid_at = CASE WHEN p_status = 'paid' THEN NOW() ELSE paid_at END WHERE id = o.id;
    IF p_status = 'paid' AND o.partner_id IS NOT NULL AND o.total_cents > 0 THEN
        SELECT * INTO p FROM cloud_partners WHERE user_id = o.partner_id;
        IF FOUND THEN
            INSERT INTO partner_commissions (partner_id, order_id, description, base_cents, pct, amount_cents)
            VALUES (p.user_id, o.id, o.plan_name || ' · pedido ' || o.number, o.total_cents, p.commission_pct, floor(o.total_cents * p.commission_pct / 100)::INT)
            ON CONFLICT (order_id) DO UPDATE SET status = 'pending', released_at = NULL WHERE partner_commissions.status = 'cancelled';
        END IF;
    ELSIF p_status = 'cancelled' THEN
        UPDATE partner_commissions SET status = 'cancelled' WHERE order_id = o.id;
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.admin_partner_set(p_partner UUID, p_status TEXT, p_pct NUMERIC, p_note TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
    IF NOT is_cloud_admin() THEN RAISE EXCEPTION 'Acesso restrito.'; END IF;
    IF p_status NOT IN ('approved','rejected','suspended') THEN RAISE EXCEPTION 'Situação inválida.'; END IF;
    IF p_pct IS NULL OR p_pct NOT BETWEEN 0 AND 30 THEN RAISE EXCEPTION 'A comissão vai de 0 a 30%%.'; END IF;
    UPDATE cloud_partners SET status = p_status, commission_pct = p_pct, admin_note = NULLIF(LEFT(trim(COALESCE(p_note, '')), 500), '') WHERE user_id = p_partner;
    IF NOT FOUND THEN RAISE EXCEPTION 'Parceiro não encontrado.'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.admin_lead_set(p_lead UUID, p_status TEXT, p_price INT, p_margin INT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE l partner_leads; pct NUMERIC; st TEXT;
BEGIN
    IF NOT is_cloud_admin() THEN RAISE EXCEPTION 'Acesso restrito.'; END IF;
    IF p_status NOT IN ('new','contact','proposal','won','lost') THEN RAISE EXCEPTION 'Situação inválida.'; END IF;
    SELECT * INTO l FROM partner_leads WHERE id = p_lead FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Indicação não encontrada.'; END IF;
    IF p_status = 'won' AND COALESCE(p_price, 0) < 1 THEN RAISE EXCEPTION 'Informe o valor da venda.'; END IF;
    SELECT status INTO st FROM partner_commissions WHERE lead_id = l.id FOR UPDATE;
    IF st = 'released' THEN RAISE EXCEPTION 'A comissão desta venda já foi liberada. Cancele a comissão antes de mudar a indicação.'; END IF;
    UPDATE partner_leads SET status = p_status, price_cents = p_price, margin_cents = COALESCE(p_margin, 0) WHERE id = l.id;
    IF p_status = 'won' THEN
        SELECT commission_pct INTO pct FROM cloud_partners WHERE user_id = l.partner_id;
        INSERT INTO partner_commissions AS c (partner_id, lead_id, description, base_cents, pct, margin_cents, amount_cents)
        VALUES (l.partner_id, l.id, l.client_name, p_price, pct, COALESCE(p_margin, 0), floor(p_price::NUMERIC * pct / 100)::INT + COALESCE(p_margin, 0))
        ON CONFLICT (lead_id) DO UPDATE SET base_cents = EXCLUDED.base_cents, pct = EXCLUDED.pct, margin_cents = EXCLUDED.margin_cents,
            amount_cents = EXCLUDED.amount_cents, status = 'pending', released_at = NULL;
    ELSE
        UPDATE partner_commissions SET status = 'cancelled' WHERE lead_id = l.id;
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.admin_commission_set(p_id UUID, p_status TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
    IF NOT is_cloud_admin() THEN RAISE EXCEPTION 'Acesso restrito.'; END IF;
    IF p_status NOT IN ('released','cancelled') THEN RAISE EXCEPTION 'Situação inválida.'; END IF;
    UPDATE partner_commissions SET status = p_status, released_at = CASE WHEN p_status = 'released' THEN NOW() END
     WHERE id = p_id AND status <> 'cancelled';
    IF NOT FOUND THEN RAISE EXCEPTION 'Comissão não encontrada ou já cancelada.'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.admin_withdrawal_set(p_id UUID, p_status TEXT, p_note TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
    IF NOT is_cloud_admin() THEN RAISE EXCEPTION 'Acesso restrito.'; END IF;
    IF p_status NOT IN ('paid','rejected') THEN RAISE EXCEPTION 'Situação inválida.'; END IF;
    UPDATE partner_withdrawals SET status = p_status, admin_note = NULLIF(LEFT(trim(COALESCE(p_note, '')), 500), ''), resolved_at = NOW()
     WHERE id = p_id AND status = 'requested';
    IF NOT FOUND THEN RAISE EXCEPTION 'Este saque já foi resolvido.'; END IF;
END $$;

-- PERMISSÕES: nada para visitante; funções internas só por dentro das outras.
DO $$
DECLARE f RECORD;
BEGIN
  FOR f IN SELECT oid::regprocedure AS s, proname FROM pg_proc
            WHERE pronamespace = 'public'::regnamespace
              AND proname IN ('partner_apply','partner_ok','partner_update','partner_lead_create','partner_lead_margin','partner_balance','partner_wallet','partner_withdraw',
                              'admin_order_set','admin_partner_set','admin_lead_set','admin_commission_set','admin_withdrawal_set') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.s);
    IF f.proname NOT IN ('partner_ok','partner_balance') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.s);
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
