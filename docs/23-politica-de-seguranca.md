# Política de segurança

> §23, item 17. As regras que valem para quem opera e mantém o sistema. O que
> está aqui não é aspiração: cada item descreve algo que o software já aplica ou
> que a operação precisa aplicar, e aponta onde isso é verificado.
>
> Referências: OWASP ASVS, OWASP Top 10, OWASP API Security Top 10, OWASP MASVS.
> A verificação está em [`10-fase7-seguranca.md`](10-fase7-seguranca.md) e no
> [relatório de homologação](11-homologacao.md).

---

## 1. Princípios

1. **Falhar fechado.** Na dúvida, o sistema não abre: manda para a portaria. O
   isolamento entre condomínios também falha fechado — sem o contexto certo, o
   banco não devolve linha nenhuma.
2. **Nenhum controle automático tranca ninguém do lado de fora.** Bloqueio de
   conta, limite por IP e alerta de segurança existem; **nenhum deles toca no
   portão**. Quem decide bloquear acesso físico é pessoa.
3. **Menor privilégio, inclusive para o dono.** O superadministrador não entra no
   cadastro dos condomínios pelas rotas deles.
4. **Registro antes de conveniência.** Nada de "entrar como outra pessoa". Toda
   abertura tem nome e motivo.
5. **O segredo nunca mora no código nem no arquivo de configuração.** Os arquivos
   guardam o **nome** da variável de ambiente.

---

## 2. Contas e senhas

| Regra | Como é aplicada |
|---|---|
| Senha com Argon2id | `password.ts`, parâmetros do OWASP |
| Mínimo de 10 caracteres, sem senha óbvia, sem só números, sem o próprio nome | `checkPasswordPolicy` |
| **MFA obrigatório** para superadministrador, suporte, administração e síndico | Recusa de login sem configurar |
| Bloqueio após 5 erros, por 15 minutos | Contado na conta, não só em memória |
| Limite por IP nas rotas de login | 20 por minuto |
| Sessão de 30 dias, com renovação que **gira a cada uso** | Reuso de token derruba a família inteira |
| Sair revoga na hora | Não espera o token de acesso expirar |
| Troca de senha exige a senha atual | Token roubado não toma a conta |
| Recuperação por e-mail: uso único, 30 minutos, só o hash no banco | E quem tem MFA **precisa do segundo fator também na recuperação** |

**Operação:**

- senha inicial é entregue **uma vez** e deve ser trocada no primeiro acesso;
- **códigos de recuperação do MFA** são mostrados uma vez — guarde em
  gerenciador de senhas, não em papel na gaveta da guarita;
- porteiro demitido tem a senha de portaria **revogada no mesmo dia**;
- ninguém empresta senha. A abertura fica no nome de quem mandou abrir.

---

## 3. Perfis e permissão

Seis papéis: superadministrador, suporte, administração do condomínio, síndico,
porteiro, morador (titular e dependente).

**Cada perfil tem a permissão mínima, conferida no servidor em toda operação.**
Esconder botão não é controle de acesso — e isso é verificado chamando as rotas
por HTTP, sem passar pela tela
([`verifica-fase7.ts`](../scripts/e2e/verifica-fase7.ts), seções 3 a 5).

Regras que valem sempre:

- morador cadastra veículo da própria unidade, e ele nasce **pendente**;
- morador **não** aprova o próprio veículo;
- porteiro **não** define a própria senha de portaria;
- a senha de portaria é **separada** da senha da conta.

---

## 4. Equipamentos

| Regra | Situação |
|---|---|
| Cada câmera, controladora e servidor tem **identidade própria** | Aplicado: segredo por equipamento, chave Ed25519 por servidor |
| **Nunca senha de fábrica** | Operação: conferido na instalação e no inventário trimestral |
| **Nunca senha compartilhada entre equipamentos** | Aplicado: `segredoEm` por câmera. O `diagnostico` avisa quando alguma ainda usa o segredo comum |
| Dispositivo desconhecido não envia comando | Aplicado: sem o segredo certo, o receptor recusa |
| Autenticação **mútua** | **Parcial.** Servidor local ↔ nuvem é mútuo (desafio Ed25519 num sentido, pacote assinado no outro). Câmera e controladora autenticam-se ao servidor, não o contrário — mitigado por segmento de rede isolado |
| Driver não verificado em bancada | Só sobe com `PERMITIR_CONTROLADORA_NAO_VERIFICADA=1`, que é decisão registrada |

---

## 5. Rede

- Segmentos separados: administrativa, câmeras, automação, moradores e serviços
  locais.
- **As câmeras não alcançam as demais redes.**
- Serviços desnecessários desligados.
- Nada administrativo exposto na internet.
- O servidor local fica **trancado**; quem tem acesso físico a ele tem acesso ao
  cache do condomínio e ao hash da senha de portaria.

Verificado na vistoria e registrado no
[inventário](18-inventario-de-equipamentos.md). É configuração de rede, não
software.

---

## 6. API

| Regra | Como é |
|---|---|
| HTTPS obrigatório | **Pendente de implantação**: a API não termina TLS; é o proxy reverso à frente dela. `TRUST_PROXY` existe para isso |
| Token com expiração e rotação | Acesso de 15 min; renovação gira a cada uso |
| Limite de requisições | Por rota e por IP |
| Validação de toda entrada | Esquema em todo corpo e todo parâmetro; corpo acima de 100 kB recusado |
| SQL injection | Consultas parametrizadas; verificado com cargas reais |
| XSS | A API só responde JSON em rota de dados; cabeçalhos do helmet |
| CSRF | Cookie `HttpOnly`, `SameSite=Strict`, preso em `/auth`; a API não responde CORS |
| IDOR | Id do vizinho pelo caminho direto responde 404, não 200 |
| Idempotência e anti-replay | Evento tem id próprio; código TOTP não vale duas vezes; token de instalação é de uso único |
| Comando de portão nunca sem autenticação forte | Portaria exige sessão com senha própria; nuvem exige sessão e papel |

---

## 7. Dados

| Dado | Proteção |
|---|---|
| Placa | Cifrada (AES-256-GCM); índice cego (HMAC) para busca e unicidade |
| Segredo do MFA | Cifrado |
| Senha | Hash Argon2id |
| Isolamento por condomínio | RLS com FORCE no PostgreSQL |
| Auditoria e histórico | Somente inserção, por gatilho |
| Mensagens | **Nunca** contêm placa — há teste que recusa |
| Push | Placa escondida (`•••••17`): ele aparece em tela bloqueada |
| Backup | Cifrado com chave **própria**, separada da chave dos campos |

**Regra de ouro do banco:** o usuário da aplicação **não** pode ser superusuário
nem ter `BYPASSRLS`. Superusuário ignora o RLS e o isolamento entre condomínios
desaparece sem aviso. O papel do backup é separado justamente por precisar de
`BYPASSRLS`.

---

## 8. Detecção e alerta

O sistema percebe e avisa (sem bloquear):

- entradas recusadas em série;
- placa bloqueada aparecendo no portão;
- permissões concedidas em lote;
- força bruta de login;
- tentativa de abrir condomínio alheio;
- volume anormal de visitantes por unidade;
- relógio suspeito no servidor local;
- abuso do botão de emergência;
- indício de placa clonada;
- equipamento sem resposta e disco acabando.

Cada alerta sai **uma vez a cada três horas por assunto**: alerta repetido é
alerta que a pessoa aprende a ignorar.

---

## 9. Obrigações de quem opera

| Quem | O quê |
|---|---|
| **Plataforma** | Backup diário com cópia externa; restauração verificada mensalmente; atualização com teste e rollback; responder a incidente conforme o [plano](25-resposta-a-incidentes.md) |
| **Condomínio** | Manter o cadastro correto; revogar acesso de quem sai; guardar a chave do servidor local; manter a rede segmentada |
| **Porteiro** | Não emprestar senha; escrever motivo em toda abertura manual; não abrir quando a tela avisar de placa clonada |
| **Morador** | Trocar a senha inicial; manter a cor do veículo correta; usar o botão de emergência para emergência |

---

## 10. Antes de produção

Três coisas que o §19 exige e que **ainda não foram feitas**:

1. **Análise de vulnerabilidades e teste de invasão controlado** por terceiro.
   Escopo sugerido em [`11-homologacao.md`](11-homologacao.md) §7.
2. **HTTPS** em toda a plataforma e, se possível, na rede da portaria.
3. **Medição do reconhecimento em campo**, com zero falsas autorizações
   ([`20-homologacao-em-campo.md`](20-homologacao-em-campo.md)).

Enquanto 3 não estiver feita, **a abertura automática fica desligada**.

---

## 11. Revisão desta política

A cada 6 meses, ou sempre que: entrar um papel novo, mudar o modelo de
isolamento, houver incidente, ou sair o relatório do teste de invasão.

| Versão | Data | O que mudou | Quem revisou |
|---|---|---|---|
| 1.0 | 2026-12-15 | Primeira versão, Fase 8 | |
