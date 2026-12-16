// Metro com as dependências desta pasta, e SÓ desta pasta.
//
// `apps/celular` fica dentro do monorepo mas FORA dos workspaces (ver o
// package.json da raiz). Sem o bloqueio abaixo, o Metro sobe a árvore de pastas
// e acha o `node_modules` da raiz, que tem outro React — e um app com dois
// Reacts quebra em tempo de execução, reclamando de hooks, de um jeito que não
// aponta para a causa.
//
// O que NÃO dá para usar aqui é `disableHierarchicalLookup`: ele também impede
// o Metro de achar dependência ANINHADA (por exemplo
// `expo-router/node_modules/@expo/metro-runtime`, que não foi hasteada), e aí o
// app nem empacota — testado. A busca para cima continua ligada; o que muda é
// que a pasta de dependências da raiz fica barrada.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');

/** Escapa um caminho para usar dentro de expressão regular. */
function paraRegex(texto) {
  return texto.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
}

const config = getDefaultConfig(__dirname);

const dependenciasDaRaiz = path.resolve(__dirname, '..', '..', 'node_modules') + path.sep;

config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
config.resolver.blockList = [new RegExp('^' + paraRegex(dependenciasDaRaiz))];

module.exports = config;
