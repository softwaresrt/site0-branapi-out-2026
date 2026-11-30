# Branapi Cloud — configuração (10 minutos)

Telas: `/cloud/login/` · `/cloud/cadastro/` · `/cloud/` · `/cloud/servidor/?id=…` · `/cloud/conta/` · `/cloud/suporte/` · `/cloud/admin/`

## 1. Banco
Supabase > SQL Editor > rode `supabase/cloud.sql` inteiro (é idempotente, pode rodar de novo sempre que atualizar).
Depois torne você admin (troque o e-mail):

    INSERT INTO public.cloud_admins (user_id)
    SELECT id FROM auth.users WHERE email = 'SEU-EMAIL@branapi.com' ON CONFLICT DO NOTHING;

O usuário precisa existir antes em Authentication > Users.

## 2. Edge Functions
Faça o deploy das 3 funções (com `--no-verify-jwt`, pois a autenticação é validada dentro de cada função / token do agente):

    supabase functions deploy cloud-admin --no-verify-jwt
    supabase functions deploy cloud-server --no-verify-jwt
    supabase functions deploy cloud-telemetry --no-verify-jwt

Secrets (Edge Functions > Secrets):
- `ALLOWED_ORIGINS` = `https://branapi.com,https://www.branapi.com`
- Opcionais (apenas se quiser ligar/desligar/reiniciar via API do provedor):
  - `PROVIDER_API_URL` = ex: `https://api-servidores.locaweb.com.br/v1`
  - `PROVIDER_API_TOKEN` = token da API do provedor
  - `PROVIDER_TYPE` = `locaweb` (ou `generic`)
- `CLOUD_DEMO_METRICS` = `true` apenas para testar a tela sem agente ou provedor

## 3. Espelhamento Real da VPS (100% White-Label / Sem nome do provedor)
Não depende de API do provedor para métricas de sistema:
1. Entre em `/cloud/admin/` e crie ou edite o servidor do cliente.
2. Na seção **Espelhamento de Uso em Tempo Real (Agente Branapi na VPS)**, copie o comando de 1 linha (`curl ... | sudo bash`).
3. Execute esse comando via SSH na VPS Linux/Ubuntu (`root` ou `sudo`).
4. Em poucos segundos, o painel do cliente (`/cloud/servidor/?id=...`) começa a mostrar em tempo real: **CPU %, RAM (GB e %), Disco (GB e %), Tráfego mensal acumulado (GB), Rede Entrada/Saída (Mbps), Load Average, Swap, Processos ativos, Top 5 processos e Gráficos de 24h**, além do botão **Fazer Upgrade / Aumentar capacidade**.

## 4. Auth
Authentication > URL Configuration: em Redirect URLs adicione `https://branapi.com/cloud/login/` e `https://www.branapi.com/cloud/login/`.
Em Providers > Email decida se exige confirmação de e-mail (o cadastro funciona nos dois casos).

## 5. Sigilo do fornecedor
- O ID da VPS, conta, anotações internas e `agent_token` ficam em `cloud_server_backend` (sem acesso para clientes).
- As métricas brutas ficam em `cloud_server_metrics` (sem acesso direto para clientes).
- Apenas as Edge Functions falam com o banco de métricas e com o provedor: o navegador do cliente recebe somente números normalizados com a marca **Branapi Cloud**, sem nenhuma menção ou cabeçalho de fornecedores externos.
