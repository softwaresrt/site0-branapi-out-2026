-- CRM v2: mais etapas (frio, em análise, stand-by), produto, mês do lead, valor à vista e condição de pagamento
ALTER TABLE public.gestao_oportunidades ADD COLUMN IF NOT EXISTS empresa varchar(120);
ALTER TABLE public.gestao_oportunidades ADD COLUMN IF NOT EXISTS produto varchar(60);
ALTER TABLE public.gestao_oportunidades ADD COLUMN IF NOT EXISTS data_lead date;
ALTER TABLE public.gestao_oportunidades ADD COLUMN IF NOT EXISTS valor_avista numeric(12,2);
ALTER TABLE public.gestao_oportunidades ADD COLUMN IF NOT EXISTS condicao_pagamento varchar(160);
DO $$ DECLARE c text; BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.gestao_oportunidades'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%etapa%' LOOP
    EXECUTE format('ALTER TABLE public.gestao_oportunidades DROP CONSTRAINT %I', c);
  END LOOP;
END $$;
ALTER TABLE public.gestao_oportunidades ADD CONSTRAINT gestao_oportunidades_etapa_check
  CHECK (etapa IN ('lead','frio','contato','analise','proposta','negociacao','standby','ganho','perdido'));
ALTER TABLE public.gestao_oportunidades DROP CONSTRAINT IF EXISTS gestao_oportunidades_valor_avista_check;
ALTER TABLE public.gestao_oportunidades ADD CONSTRAINT gestao_oportunidades_valor_avista_check CHECK (valor_avista IS NULL OR valor_avista >= 0);
NOTIFY pgrst, 'reload schema';
