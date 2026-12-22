# Chinelos Du Pé
Vitrine estática com funções Node.js na Vercel e PostgreSQL. A loja não usa PHP/MySQL no código atual.

- `/`: catálogo, filtros, favoritos e sacola.
- `/conta.html`: cadastro e login.
- `/admin.html`: pedidos, cupons, preços e gestão administrativa.
- `/estoque.html`: estoque exclusivo para o administrador (altera apenas quantidades).
- `/api/account`, `/api/store`, `/api/inventory`: APIs da loja.

## Configuração
Configure `DATABASE_URL`, `ADMIN_EMAIL` e uma senha forte, exclusiva em `ADMIN_PASSWORD` nas variáveis privadas do projeto Vercel. Nunca inclua segredos no GitHub. O banco deve usar TLS, backup e acesso restrito. O código atual inicializa tabelas nas APIs; antes da operação real, migrar a inicialização para uma rotina de implantação controlada e restringir as permissões do usuário de runtime. Teste em ambiente isolado.

## Segurança e lançamento
Sessões protegidas por cookies HttpOnly/Secure/SameSite, hashes scrypt, consultas parametrizadas, checagem de origem, autorização administrativa e limite de tentativas por conta e IP. A gestão dedicada de estoque rejeita edições desatualizadas e registra a alteração em transação. Sessão administrativa de 2 horas. O saldo real deve ser conferido antes do lançamento. A CSP ainda permite JS/CSS inline; externalizar scripts e eventos antes de restringi-la mais.

**Não está pronta para receber pagamentos online reais.** O checkout atual gera pedidos pendentes, não cobra cartões e não confirma pagamento. Não há gateway verificado, webhooks autenticados, proteção completa contra duplicidade de cobranças, expiração de reservas nem estornos. Não colete dados de cartão. Use checkout hospedado pelo provedor, valide assinatura e consulte o pagamento no servidor (valor, moeda, pedido e conta recebedora), trate repetições e cancelamentos, e só marque como pago após confirmação. Teste no ambiente de testes do provedor primeiro.

Antes de operar com dados reais: recuperação/verificação de e-mail e MFA para administrador (preferencialmente autenticação gerenciada); política de retenção, acesso e exclusão de dados; monitoramento, backups testados, permissões mínimas no banco, proteção contra abuso e revisão LGPD; valide autorização, concorrência, fluxo de compra e pagamento ponta a ponta. Restrinja dados administrativos ao necessário. Não use dados reais de clientes em testes.
