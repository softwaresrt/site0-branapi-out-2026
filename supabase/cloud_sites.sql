-- BRANAPI CLOUD — vários domínios/projetos por servidor, com consumo por projeto.
-- Rodar uma vez no SQL Editor do Supabase (idempotente).

-- Domínios do servidor: [{ "domain": "agendamovva.com", "path": "/opt/movva", "label": "Movva" }]
ALTER TABLE public.cloud_servers
  ADD COLUMN IF NOT EXISTS sites JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Consumo por pasta enviado pelo agente: [{ "path": "/opt/movva", "cpu_pct": 1.2, "ram_mb": 640, "disk_gb": 1.7 }]
ALTER TABLE public.cloud_server_metrics
  ADD COLUMN IF NOT EXISTS sites JSONB NOT NULL DEFAULT '[]'::jsonb;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cloud_servers_sites_array') THEN
    ALTER TABLE public.cloud_servers
      ADD CONSTRAINT cloud_servers_sites_array CHECK (jsonb_typeof(sites) = 'array');
  END IF;
END $$;

-- Leva o domínio único antigo para a lista nova (só onde a lista está vazia)
UPDATE public.cloud_servers
   SET sites = jsonb_build_array(jsonb_build_object(
         'domain', lower(regexp_replace(regexp_replace(trim(domain_name), '^https?://', '', 'i'), '/.*$', '')),
         'path', NULL, 'label', NULL))
 WHERE sites = '[]'::jsonb AND coalesce(trim(domain_name), '') <> '';

NOTIFY pgrst, 'reload schema';
