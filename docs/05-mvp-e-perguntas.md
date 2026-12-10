# Fase 1 — MVP, cronograma, tarefas e perguntas

---

## 1. Escopo do MVP (piloto em um condomínio)

**Entra:**
- 1 entrada e 1 saída, 1 marca de câmera e 1 de controladora;
- moradores, unidades e veículos, com aprovação;
- visitante com prazo pelo app, com aviso à portaria e expiração automática;
- decisão local, sem internet, com cache assinado e outbox;
- reconhecimento com duas leituras, confiança em faixas, cor e categoria;
- portaria: eventos ao vivo, confirmação humana, abertura manual com motivo, visitantes do dia;
- emergência: botão no app, alerta em cascata, abertura remota, detecção de viatura só como alerta;
- histórico e avisos ao morador;
- superadmin: condomínios, instalação do servidor local por um comando, saúde de todos;
- auditoria, MFA, isolamento, backup cifrado e monitoramento;
- simulador e testes da §19 do prompt.

**Fica para depois:**
- várias marcas de equipamento;
- marca e modelo completos usados na decisão;
- 4G automático;
- relatórios avançados;
- itens da §25 do prompt.

---

## 2. Cronograma estimado

Trabalho com você validando cada fase. Os prazos dependem de eu ter o hardware de bancada.

| Fase | Duração | Entregável |
|---|---|---|
| 2. Infraestrutura | 2 semanas | Repositório, CI, banco, autenticação, canal nuvem ↔ local com certificado |
| 3. Backend | 3–4 semanas | API completa com regras, histórico, auditoria e isolamento testado |
| 4. Reconhecimento | 2–3 semanas | Serviço de reconhecimento, driver da câmera escolhida, simulador de câmera |
| 5. Automação e contingência | 3 semanas | Driver da controladora, máquina de estados, offline, sincronização, **bancada** |
| 6. Interfaces | 4 semanas | Superadmin, painel do condomínio, portaria, app |
| 7. Segurança e testes | 2 semanas | Relatório de homologação, varredura, teste de invasão controlado |
| 8. Implantação no piloto | 2–3 semanas | Vistoria, instalação, **teste de campo do LPR**, treinamento, operação assistida |
| **Total** | **≈ 18–21 semanas** | |

---

## 3. Próximas tarefas (Fase 2), se você aprovar

1. Repositório `smartgate` no GitHub (privado), com CI igual ao do D&D CLUB.
2. Estrutura de pastas da §6 de `02-arquitetura.md`.
3. Banco: migrações das entidades de `02-arquitetura.md` §7, com Row-Level Security e auditoria imutável.
4. Autenticação: Argon2id, MFA, sessões, perfis por condomínio. Aproveitar o código do D&D CLUB.
5. Canal nuvem ↔ local: emissão de certificado por servidor, WebSocket com mTLS, pacote assinado, outbox com confirmação.
6. Pacote `regras` com testes de todos os casos funcionais da §19 do prompt.
7. Simulador mínimo (câmera e portão) para o primeiro teste ponta a ponta.

---

## 4. Perguntas que você precisa responder

Cada pergunta vem com a minha recomendação.

1. **Linguagem: TypeScript/NestJS (como o D&D CLUB) ou PHP/Laravel (do prompt)?**
   → **Recomendo TypeScript.** Reaproveita autenticação, 2FA, auditoria, cifra, isolamento, CI e backup já testados, e você mantém uma linguagem só.

2. **Câmera do piloto: Intelbras ou Hikvision?**
   → **Recomendo comprar uma de cada para bancada** (ou começar pela que o seu fornecedor tiver) e decidir pela que entregar o evento HTTP mais completo. Antes de comprar, peça à Intelbras a documentação da API de LPR pelo suporte (WhatsApp (48) 2106-0006).

3. **Controladora: Control iD ou módulo de E/S industrial?**
   → **Recomendo testar a Control iD primeiro** (brasileira, API aberta). Se ela não ler os sensores de posição, usar o módulo de E/S.

4. **Já existe um condomínio para o piloto?** Qual tipo de portão e automatizador ele tem?
   → A vistoria desse portão define boa parte da Fase 5.

5. **Saída de veículos: abre por leitura de placa ou só pelo laço indutivo?**
   → **Recomendo laço na saída com leitura de placa registrando**, sem barrar. Quem já está dentro sai; barrar na saída cria risco de prender alguém.

6. **O motor do portão entra no nobreak?**
   → **Recomendo não na v1:** sem energia, abertura manual documentada. É mais barato e mais simples de manter. Rever por condomínio.

7. **Retenção de dados padrão:** imagens por 30 dias, histórico por 12 meses, dados de visitante apagados 30 dias depois do fim da liberação. Pode ser?
   → **Recomendo** esses prazos, com revisão do jurídico.

8. **Cache sem internet:** por quanto tempo o servidor local pode decidir sem sincronizar?
   → **Recomendo 7 dias.** Depois disso, moradores continuam entrando e visitantes novos passam pela portaria.

9. **MFA para morador: obrigatório ou opcional?**
   → **Recomendo opcional**, oferecido em destaque. Obrigatório para síndico e administradores.

10. **Emergência: quanto tempo dura o modo após o botão?**
    → **Recomendo 20 minutos**, configurável pelo condomínio, com limite de 3 acionamentos por unidade por mês antes de alertar o síndico.

11. **Onde hospedar a nuvem?**
    → **Recomendo um VPS simples no piloto** (custo baixo) e Postgres gerenciado a partir de uns 10 condomínios.

12. **Hardware de bancada:** você consegue comprar agora uma câmera LPR, uma controladora e um mini PC para eu integrar e testar?
    → Sem isso, consigo avançar as Fases 2, 3 e parte da 6 com o simulador, mas não a 4 e a 5.

13. **Nome do produto:** fica SmartGate?
    → O nome está num ponto só de configuração. Antes de registrar a marca, pesquisar no INPI e em domínios.
