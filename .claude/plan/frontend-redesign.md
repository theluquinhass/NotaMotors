# Redesenho do frontend (aprovado em 30/11/2026)

Direção: **Painel profissional**. Fonte: **Inter instalada no projeto** (`@fontsource/inter`, dependência aprovada).

## Etapa 1 — base (muda todas as telas)

- Tokens em `styles.css`: cores claro/escuro refinadas, Inter, sombras, raios, espaçamentos, foco visível, transições curtas (respeitando `prefers-reduced-motion`).
- `components/icons.tsx`: ícones SVG próprios (sem biblioteca).
- `AppLayout`: menu lateral fixo com ícones; loja, usuário e Sair no rodapé do menu; no celular, gaveta com botão ☰; aviso de teste como selo no topo.
- `AuthLayout`: tela dividida com painel da marca (some no celular).
- Componentes: botões, campos, cartões, listas, filtros em pílula, badges, paginação, estados vazios com ícone.

## Etapa 2 — telas

- Painel inicial: números (em estoque, reservados, rascunhos, vendas confirmadas) com a API existente; últimas entradas; atalhos (entrada por compra só para o dono).
- Cabeçalho padrão (título, subtítulo, ação) em todas as telas; destaque de preço e situação nos detalhes.
- Revisão no navegador: claro, escuro, celular.

## Regras

- Sem mudar API nem lógica; manter os nomes acessíveis usados pelos testes.
- `pnpm check` passando ao fim de cada etapa.
