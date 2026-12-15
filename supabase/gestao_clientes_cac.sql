-- CAC e origem por cliente (Gestão Branapi)
ALTER TABLE public.gestao_clientes ADD COLUMN IF NOT EXISTS cac numeric(12,2);
ALTER TABLE public.gestao_clientes ADD COLUMN IF NOT EXISTS origem varchar(40);
COMMENT ON COLUMN public.gestao_clientes.cac IS 'Custo de aquisição do cliente: anúncios, comissão, indicação, visitas etc.';
COMMENT ON COLUMN public.gestao_clientes.origem IS 'Canal de aquisição: Indicação, Site, Instagram, WhatsApp, Google, Tráfego pago, Outro';
NOTIFY pgrst, 'reload schema';
