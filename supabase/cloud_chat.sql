-- ============================================================================
-- CHAMADOS: nome do atendente e quem enviou cada mensagem
-- Rode inteiro no Supabase > SQL Editor (projeto BRANAPI-BLOG). Pode rodar de novo.
-- ============================================================================
ALTER TABLE public.cloud_ticket_messages ADD COLUMN IF NOT EXISTS sender_name VARCHAR(160);

-- O banco define autor, papel e nome. O navegador não consegue forjar nenhum deles.
CREATE OR REPLACE FUNCTION public.cloud_ticket_message_author()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE dono UUID;
BEGIN
    SELECT user_id INTO dono FROM public.cloud_tickets WHERE id = NEW.ticket_id;
    IF auth.uid() IS NOT NULL THEN
        NEW.sender_id := auth.uid();
    END IF;
    IF NEW.sender_id IS DISTINCT FROM dono THEN
        NEW.sender_role := 'admin';
    END IF;
    SELECT NULLIF(TRIM(full_name), '') INTO NEW.sender_name
      FROM public.cloud_profiles WHERE id = NEW.sender_id;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.cloud_ticket_message_author() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trigger_cloud_ticket_message_author ON public.cloud_ticket_messages;
CREATE TRIGGER trigger_cloud_ticket_message_author
BEFORE INSERT ON public.cloud_ticket_messages
FOR EACH ROW EXECUTE FUNCTION public.cloud_ticket_message_author();

-- Corrige as mensagens antigas: quem não é o dono do chamado é da equipe.
UPDATE public.cloud_ticket_messages m
   SET sender_role = 'admin'
  FROM public.cloud_tickets t
 WHERE t.id = m.ticket_id AND m.sender_id <> t.user_id AND m.sender_role <> 'admin';

UPDATE public.cloud_ticket_messages m
   SET sender_name = NULLIF(TRIM(p.full_name), '')
  FROM public.cloud_profiles p
 WHERE p.id = m.sender_id AND m.sender_name IS NULL;

NOTIFY pgrst, 'reload schema';
