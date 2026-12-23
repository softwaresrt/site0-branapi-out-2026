-- ============================================================================
-- CHECKOUT: planos, pedidos, cupons e chave Pix
-- Rode inteiro no Supabase > SQL Editor (projeto BRANAPI-BLOG). Pode rodar de novo.
-- O preço, o desconto e o total são sempre calculados aqui, nunca no navegador.
-- ============================================================================

-- 1. DADOS DO CLIENTE ---------------------------------------------------------
ALTER TABLE public.cloud_profiles ADD COLUMN IF NOT EXISTS document VARCHAR(14);
GRANT UPDATE (document) ON public.cloud_profiles TO authenticated;

CREATE OR REPLACE FUNCTION public.cloud_doc_ok(d TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE SET search_path = public
AS $$
DECLARE n INT := length(d); s INT; r INT; i INT; k INT; w INT;
BEGIN
    IF d IS NULL OR d !~ '^(\d{11}|\d{14})$' OR d ~ '^(\d)\1+$' THEN RETURN FALSE; END IF;
    FOR k IN (n - 2)..(n - 1) LOOP
        s := 0;
        FOR i IN 1..k LOOP
            w := k + 2 - i;
            IF n = 14 AND w > 9 THEN w := w - 8; END IF;
            s := s + substr(d, i, 1)::INT * w;
        END LOOP;
        r := 11 - (s % 11);
        IF r > 9 THEN r := 0; END IF;
        IF r <> substr(d, k + 1, 1)::INT THEN RETURN FALSE; END IF;
    END LOOP;
    RETURN TRUE;
END $$;

-- 2. PLANOS (valores em centavos) ---------------------------------------------
CREATE TABLE IF NOT EXISTS public.cloud_plans (
    key           VARCHAR(24) PRIMARY KEY,
    name          VARCHAR(80) NOT NULL,
    monthly_cents INT NOT NULL CHECK (monthly_cents > 0),
    yearly_cents  INT NOT NULL CHECK (yearly_cents > 0),
    vcpu INT NOT NULL, ram_gb INT NOT NULL, disk_gb INT NOT NULL, traffic_gb INT NOT NULL,
    sort INT NOT NULL DEFAULT 0
);
INSERT INTO public.cloud_plans VALUES
    ('starter',    'Cloud Starter',     6900,  59000, 1,  2,  40,  1000, 1),
    ('business',   'Cloud Business',   11900,  99900, 2,  4, 100,  2000, 2),
    ('enterprise', 'Cloud Enterprise', 22900, 189000, 4,  8, 250,  5000, 3),
    ('scale',      'Cloud Scale',      34900, 289900, 8, 16, 500, 10000, 4)
ON CONFLICT (key) DO NOTHING;
ALTER TABLE public.cloud_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "planos publicos" ON public.cloud_plans;
CREATE POLICY "planos publicos" ON public.cloud_plans FOR SELECT TO anon, authenticated USING (TRUE);
REVOKE ALL ON public.cloud_plans FROM anon, authenticated;
GRANT SELECT ON public.cloud_plans TO anon, authenticated;

-- 3. RECEBIMENTO POR PIX ------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cloud_payment_settings (
    id       INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    pix_key  VARCHAR(77),
    pix_name VARCHAR(25),
    pix_city VARCHAR(15),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO public.cloud_payment_settings (id) VALUES (1) ON CONFLICT DO NOTHING;
ALTER TABLE public.cloud_payment_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "logado le pix" ON public.cloud_payment_settings;
CREATE POLICY "logado le pix" ON public.cloud_payment_settings FOR SELECT TO authenticated USING (TRUE);
DROP POLICY IF EXISTS "admin edita pix" ON public.cloud_payment_settings;
CREATE POLICY "admin edita pix" ON public.cloud_payment_settings FOR UPDATE TO authenticated
    USING (public.is_cloud_admin()) WITH CHECK (public.is_cloud_admin());
REVOKE ALL ON public.cloud_payment_settings FROM anon, authenticated;
GRANT SELECT, UPDATE ON public.cloud_payment_settings TO authenticated;

-- 4. CUPONS (só a equipe lê; o cliente só descobre se o código dele vale) ------
CREATE TABLE IF NOT EXISTS public.cloud_coupons (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code          VARCHAR(32) NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_-]{3,32}$'),
    kind          VARCHAR(8) NOT NULL CHECK (kind IN ('percent','fixed')),
    value         INT NOT NULL CHECK (value > 0 AND (kind = 'fixed' OR value <= 100)), -- % ou centavos
    max_uses      INT CHECK (max_uses > 0),       -- vazio = sem limite
    once_per_user BOOLEAN NOT NULL DEFAULT TRUE,
    starts_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at    TIMESTAMPTZ,                    -- vazio = não expira
    active        BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.cloud_coupons ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "admin gerencia cupons" ON public.cloud_coupons;
CREATE POLICY "admin gerencia cupons" ON public.cloud_coupons FOR ALL TO authenticated
    USING (public.is_cloud_admin()) WITH CHECK (public.is_cloud_admin());
REVOKE ALL ON public.cloud_coupons FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cloud_coupons TO authenticated;

-- 5. PEDIDOS ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cloud_orders (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    number         INT GENERATED ALWAYS AS IDENTITY (START WITH 1001) UNIQUE,
    user_id        UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    server_id      UUID REFERENCES public.cloud_servers(id) ON DELETE SET NULL,
    server_name    VARCHAR(120),
    plan_key       VARCHAR(24) NOT NULL REFERENCES public.cloud_plans(key),
    plan_name      VARCHAR(80) NOT NULL,
    cycle          VARCHAR(8) NOT NULL CHECK (cycle IN ('monthly','yearly')),
    extra_security BOOLEAN NOT NULL DEFAULT FALSE,
    subtotal_cents INT NOT NULL CHECK (subtotal_cents > 0),
    discount_cents INT NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
    total_cents    INT NOT NULL CHECK (total_cents >= 0),
    coupon_id      UUID REFERENCES public.cloud_coupons(id) ON DELETE SET NULL,
    coupon_code    VARCHAR(32),
    customer_name  VARCHAR(160) NOT NULL,
    customer_email VARCHAR(255) NOT NULL,
    customer_document VARCHAR(14) NOT NULL,
    customer_phone VARCHAR(40) NOT NULL,
    customer_company VARCHAR(160),
    partner_id     UUID,
    status         VARCHAR(12) NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending','reported','paid','cancelled')),
    expires_at     TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '3 days',
    paid_at        TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_cloud_orders_user ON public.cloud_orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cloud_orders_coupon ON public.cloud_orders (coupon_id);
ALTER TABLE public.cloud_orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "cliente le proprios pedidos" ON public.cloud_orders;
CREATE POLICY "cliente le proprios pedidos" ON public.cloud_orders FOR SELECT TO authenticated
    USING (user_id = auth.uid() OR public.is_cloud_admin());
REVOKE ALL ON public.cloud_orders FROM anon, authenticated;
GRANT SELECT ON public.cloud_orders TO authenticated;

-- 6. CÁLCULO ------------------------------------------------------------------
-- Um pedido segura o uso do cupom enquanto está aberto; se vencer ou for cancelado, o uso volta.
CREATE OR REPLACE FUNCTION public.cloud_coupon_uses(cid UUID, uid UUID DEFAULT NULL)
RETURNS INT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
    SELECT count(*)::INT FROM cloud_orders
     WHERE coupon_id = cid AND (uid IS NULL OR user_id = uid)
       AND (status IN ('reported','paid') OR (status = 'pending' AND expires_at > NOW()));
$$;

CREATE OR REPLACE FUNCTION public.cloud_price(p_plan TEXT, p_cycle TEXT, p_extra BOOLEAN, p_coupon TEXT, p_uid UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE pl cloud_plans; c cloud_coupons; sub INT; disc INT := 0; err TEXT; cod TEXT := NULLIF(upper(trim(p_coupon)), '');
BEGIN
    SELECT * INTO pl FROM cloud_plans WHERE key = p_plan;
    IF NOT FOUND OR p_cycle NOT IN ('monthly','yearly') THEN RAISE EXCEPTION 'Plano inválido.'; END IF;
    sub := CASE p_cycle WHEN 'yearly' THEN pl.yearly_cents ELSE pl.monthly_cents END;
    IF COALESCE(p_extra, FALSE) THEN sub := sub + 5900 * CASE p_cycle WHEN 'yearly' THEN 12 ELSE 1 END; END IF;
    IF cod IS NOT NULL THEN
        SELECT * INTO c FROM cloud_coupons WHERE code = cod FOR UPDATE;
        IF NOT FOUND OR NOT c.active OR c.starts_at > NOW() THEN err := 'Cupom inválido.';
        ELSIF c.expires_at IS NOT NULL AND c.expires_at <= NOW() THEN err := 'Este cupom expirou.';
        ELSIF c.max_uses IS NOT NULL AND cloud_coupon_uses(c.id) >= c.max_uses THEN err := 'Este cupom já foi todo utilizado.';
        ELSIF c.once_per_user AND cloud_coupon_uses(c.id, p_uid) > 0 THEN err := 'Você já usou este cupom.';
        ELSE disc := CASE c.kind WHEN 'percent' THEN round(sub * c.value / 100.0)::INT ELSE LEAST(c.value, sub) END;
        END IF;
    END IF;
    RETURN jsonb_build_object('plan_name', pl.name, 'subtotal', sub, 'discount', disc, 'total', sub - disc,
        'coupon', CASE WHEN err IS NULL THEN cod END, 'coupon_id', CASE WHEN err IS NULL THEN c.id END, 'coupon_error', err);
END $$;

CREATE OR REPLACE FUNCTION public.checkout_quote(p_plan TEXT, p_cycle TEXT, p_extra BOOLEAN DEFAULT FALSE, p_coupon TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre na sua conta.'; END IF;
    RETURN cloud_price(p_plan, p_cycle, p_extra, p_coupon, auth.uid()) - 'coupon_id';
END $$;

CREATE OR REPLACE FUNCTION public.checkout_create(
    p_plan TEXT, p_cycle TEXT, p_extra BOOLEAN, p_coupon TEXT,
    p_name TEXT, p_document TEXT, p_phone TEXT, p_company TEXT, p_server UUID, p_ref TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE u UUID := auth.uid(); q JSONB; oid UUID; em TEXT; sn TEXT; parc UUID;
    doc TEXT := regexp_replace(COALESCE(p_document, ''), '\D', '', 'g');
    tel TEXT := regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g');
    nm TEXT := LEFT(trim(COALESCE(p_name, '')), 160); co TEXT := NULLIF(LEFT(trim(COALESCE(p_company, '')), 160), '');
BEGIN
    IF u IS NULL THEN RAISE EXCEPTION 'Entre na sua conta.'; END IF;
    IF length(nm) < 3 THEN RAISE EXCEPTION 'Informe seu nome completo.'; END IF;
    IF NOT cloud_doc_ok(doc) THEN RAISE EXCEPTION 'CPF ou CNPJ inválido.'; END IF;
    IF length(tel) NOT BETWEEN 10 AND 13 THEN RAISE EXCEPTION 'Informe um WhatsApp com DDD.'; END IF;
    PERFORM pg_advisory_xact_lock(hashtext('checkout' || u::TEXT));
    IF (SELECT count(*) FROM cloud_orders WHERE user_id = u AND status = 'pending' AND expires_at > NOW()) >= 5 THEN
        RAISE EXCEPTION 'Você já tem 5 pedidos aguardando pagamento. Pague ou cancele um deles.';
    END IF;
    IF p_server IS NOT NULL THEN
        SELECT name INTO sn FROM cloud_servers WHERE id = p_server AND user_id = u;
        IF NOT FOUND THEN RAISE EXCEPTION 'Servidor não encontrado na sua conta.'; END IF;
    END IF;
    q := cloud_price(p_plan, p_cycle, p_extra, p_coupon, u);
    IF q->>'coupon_error' IS NOT NULL THEN RAISE EXCEPTION '%', q->>'coupon_error'; END IF;
    IF to_regclass('public.cloud_partners') IS NOT NULL AND NULLIF(trim(p_ref), '') IS NOT NULL THEN
        SELECT user_id INTO parc FROM cloud_partners WHERE code = lower(trim(p_ref)) AND status = 'approved' AND user_id <> u;
    END IF;
    SELECT email INTO em FROM cloud_profiles WHERE id = u;
    IF em IS NULL THEN SELECT email INTO em FROM auth.users WHERE id = u; END IF;
    UPDATE cloud_profiles SET full_name = nm, document = doc, phone = LEFT(trim(p_phone), 40), company = co WHERE id = u;
    INSERT INTO cloud_orders (user_id, server_id, server_name, plan_key, plan_name, cycle, extra_security, subtotal_cents, discount_cents, total_cents,
        coupon_id, coupon_code, customer_name, customer_email, customer_document, customer_phone, customer_company, partner_id)
    VALUES (u, p_server, sn, p_plan, q->>'plan_name', p_cycle, COALESCE(p_extra, FALSE), (q->>'subtotal')::INT, (q->>'discount')::INT, (q->>'total')::INT,
        (q->>'coupon_id')::UUID, q->>'coupon', nm, em, doc, LEFT(trim(p_phone), 40), co, parc)
    RETURNING id INTO oid;
    RETURN oid;
END $$;

-- Cliente avisa que pagou ou desiste do pedido.
CREATE OR REPLACE FUNCTION public.checkout_update(p_order UUID, p_action TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE o cloud_orders;
BEGIN
    SELECT * INTO o FROM cloud_orders WHERE id = p_order AND user_id = auth.uid() FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Pedido não encontrado.'; END IF;
    IF o.status <> 'pending' THEN RETURN o.status; END IF;
    IF p_action = 'reported' AND o.expires_at <= NOW() THEN RAISE EXCEPTION 'Este pedido venceu. Se você já pagou, fale com a gente pelo WhatsApp.'; END IF;
    IF p_action NOT IN ('reported','cancelled') THEN RAISE EXCEPTION 'Ação inválida.'; END IF;
    UPDATE cloud_orders SET status = p_action WHERE id = o.id;
    RETURN p_action;
END $$;

-- 7. EQUIPE -------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_coupons()
RETURNS TABLE (id UUID, code VARCHAR, kind VARCHAR, value INT, max_uses INT, once_per_user BOOLEAN,
               starts_at TIMESTAMPTZ, expires_at TIMESTAMPTZ, active BOOLEAN, created_at TIMESTAMPTZ, uses INT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
    SELECT c.id, c.code, c.kind, c.value, c.max_uses, c.once_per_user, c.starts_at, c.expires_at, c.active, c.created_at, cloud_coupon_uses(c.id)
      FROM cloud_coupons c WHERE is_cloud_admin() ORDER BY c.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.cloud_coupon_uses(UUID, UUID), public.cloud_price(TEXT, TEXT, BOOLEAN, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.checkout_quote(TEXT, TEXT, BOOLEAN, TEXT),
    public.checkout_create(TEXT, TEXT, BOOLEAN, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, TEXT),
    public.checkout_update(UUID, TEXT), public.admin_coupons() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.checkout_quote(TEXT, TEXT, BOOLEAN, TEXT),
    public.checkout_create(TEXT, TEXT, BOOLEAN, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, TEXT),
    public.checkout_update(UUID, TEXT), public.admin_coupons() TO authenticated;

NOTIFY pgrst, 'reload schema';
