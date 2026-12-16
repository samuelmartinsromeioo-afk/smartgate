# Documentação do SmartGate

> São 32 documentos. Este índice existe para você não precisar abrir todos para
> achar um. O critério do §23 é duro — *"outro profissional consegue manter o
> sistema só com essa documentação"* — e um índice é parte de cumpri-lo.

---

## Comece por onde você está

| Se você… | Leia, nesta ordem |
|---|---|
| **Vai implantar num condomínio** | [12 Vistoria](12-vistoria.md) → [03 Equipamentos](03-equipamentos-e-infraestrutura.md) → [13 Instalação](13-instalacao-servidor-local.md) → [20 Homologação em campo](20-homologacao-em-campo.md) |
| **Vai manter o sistema** | [19 Manutenção](19-manutencao.md) → [21 Contingência](21-contingencia-e-emergencia.md) → [24 Recuperação](24-recuperacao.md) → [26 Versões e atualização](26-versoes-e-atualizacao.md) |
| **Vai programar nele** | [02 Arquitetura](02-arquitetura.md) → [28 Diagramas](28-diagramas.md) → [29 APIs](29-api.md) → o relatório da fase que você vai mexer |
| **Vai auditar a segurança** | [23 Política de segurança](23-politica-de-seguranca.md) → [10 Fase 7](10-fase7-seguranca.md) → [11 Relatório de homologação](11-homologacao.md) → [25 Incidentes](25-resposta-a-incidentes.md) |
| **Quer saber quem pode o quê** | [30 Papéis e permissões](30-papeis-e-permissoes.md) — e, nele, o caminho de um condomínio novo |
| **Vai usar o aplicativo de celular** | [31 Aplicativo de celular](31-aplicativo-celular.md) |
| **É síndico, porteiro ou morador** | O seu manual: [15](15-manual-do-sindico.md) · [14](14-manual-do-porteiro.md) · [16](16-manual-do-morador.md) |
| **Vai assumir isto de outra pessoa** | [00 Prompt mestre](00-prompt-mestre.md) → [02 Arquitetura](02-arquitetura.md) → [11 Homologação](11-homologacao.md) → [27 Fase 8 §7](27-fase8-implantacao.md) (o que falta) |

---

## Tudo, por assunto

### O que é o produto

| | |
|---|---|
| [00 Prompt mestre](00-prompt-mestre.md) | O pedido original. **Toda decisão deste projeto responde a um § dele** |
| [01 Pesquisa](01-pesquisa.md) | Fase 0: levantamento e viabilidade |
| [02 Arquitetura](02-arquitetura.md) | Componentes, fluxos, máquina de estados, modelo de dados |
| [03 Equipamentos e infraestrutura](03-equipamentos-e-infraestrutura.md) | O que comprar, requisitos elétricos e de rede, **diagrama elétrico conceitual** |
| [04 Segurança e riscos](04-seguranca-e-riscos.md) | Fase 1: riscos e o que exige validação presencial |
| [05 MVP e perguntas](05-mvp-e-perguntas.md) | Fase 1: recorte e as perguntas que foram respondidas |
| [28 Diagramas](28-diagramas.md) | Infraestrutura, comunicação, sequências e máquina de estados |
| [29 APIs](29-api.md) | Nuvem, portaria, receptor de câmeras e contrato da controladora |

### Como foi construído

| | |
|---|---|
| [06 Fase 3 — Backend](06-fase3-backend.md) | API, cadastros, autorização, auditoria |
| [07 Fase 4 — Reconhecimento](07-fase4-reconhecimento.md) | Captura, leitura, confiança, simulador |
| [08 Fase 5 — Automação](08-fase5-automacao.md) | Controladora, estados, sensores, offline |
| [09 Fase 6 — Interfaces](09-fase6-interfaces.md) | Painéis, portaria, aplicativo do morador |
| [10 Fase 7 — Segurança](10-fase7-seguranca.md) | Suíte de ataque, recuperação de conta, push, vigilância, backup |
| [27 Fase 8 — Implantação](27-fase8-implantacao.md) | Vistoria, instalação, treinamento, operação assistida |

### Implantar

| | |
|---|---|
| [12 Vistoria](12-vistoria.md) | Ficha preenchida **no local**, antes de comprar |
| [13 Instalação do servidor local](13-instalacao-servidor-local.md) | Passo a passo, comandos prontos |
| [18 Inventário de equipamentos](18-inventario-de-equipamentos.md) | Uma ficha por condomínio |
| [20 Homologação em campo](20-homologacao-em-campo.md) | **O roteiro que libera a abertura automática** |

### Usar

| | |
|---|---|
| [14 Manual do porteiro](14-manual-do-porteiro.md) | Curto de propósito. Imprima e deixe na guarita |
| [15 Manual do síndico](15-manual-do-sindico.md) | Cadastro, aprovação, configuração, auditoria |
| [16 Manual do morador](16-manual-do-morador.md) | Veículos, visitantes, histórico, avisos |
| [17 Manual do superadministrador](17-manual-do-superadministrador.md) | A plataforma |
| [30 Papéis e permissões](30-papeis-e-permissoes.md) | **Quem pode o quê**, a linha entre plataforma e síndico, e um condomínio novo do zero ao portão abrindo |
| [31 Aplicativo de celular](31-aplicativo-celular.md) | O app do síndico (Expo): abrir no Expo Go, gerar o APK, e as armadilhas do monorepo |

### Operar

| | |
|---|---|
| [19 Manutenção](19-manutencao.md) | Rotina e sintoma → causa → o que fazer |
| [21 Contingência e emergência](21-contingencia-e-emergencia.md) | O que fazer quando para |
| [24 Recuperação](24-recuperacao.md) | Como voltar depois de uma perda |
| [25 Resposta a incidentes](25-resposta-a-incidentes.md) | Quando a suspeita é de ataque |
| [26 Versões e atualização](26-versoes-e-atualizacao.md) | O que está rodando e como mudar isso |

### Políticas e aceite

| | |
|---|---|
| [11 Relatório de homologação](11-homologacao.md) | **Documento de aceite.** §19 item por item, com página de assinaturas |
| [22 Privacidade e termos](22-privacidade-e-termos.md) | **RASCUNHO** — a descrição técnica está verificada; a forma jurídica precisa de advogado |
| [23 Política de segurança](23-politica-de-seguranca.md) | As regras de quem opera e mantém |

---

## Três coisas que vale saber antes de ler qualquer outra

1. **O portão nunca fica refém do software.** Em qualquer falha desta
   documentação, a chave de emergência abre o portão na mão. Nenhuma trava
   automática deste sistema — bloqueio de conta, limite por IP, alerta de
   segurança — toca no portão.

2. **Na dúvida, o sistema não abre: ele chama uma pessoa.** O isolamento entre
   condomínios também falha fechado: sem o contexto certo, o banco não devolve
   linha nenhuma. Isso tem custo (uma consulta mal escrita devolve zero em vez de
   erro) e é o custo certo.

3. **A abertura automática só liga depois da medição em campo**, com zero falsas
   autorizações ([20](20-homologacao-em-campo.md)). Enquanto isso, o condomínio
   opera em modo assistido e ninguém fica sem entrar.

---

## O que ainda não existe

Dito aqui para ninguém procurar e não achar:

- **Nenhuma implantação real aconteceu.** Todos os roteiros foram escritos e as
  ferramentas testadas, mas nenhum foi percorrido num condomínio.
- **Diagrama elétrico assinado** por profissional habilitado (o conceitual está
  em [03 §2](03-equipamentos-e-infraestrutura.md)).
- **Relatório de teste de invasão** por terceiro (escopo sugerido em
  [11 §7](11-homologacao.md)).
- **Privacidade e termos revisados** por advogado.
- **Registro de incidentes** (`docs/incidentes/`) — a pasta nasce com o primeiro.

A lista completa, com o porquê de cada um, está em
[27 §7](27-fase8-implantacao.md).
