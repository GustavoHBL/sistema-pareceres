/*
  Sistema de Pareceres - Educação Infantil
  © 2026 GustavoHBL. Todos os direitos reservados.
  Desenvolvido por GustavoHBL - https://github.com/GustavoHBL/sistema-pareceres
  Uso, cópia, modificação ou distribuição somente com autorização do autor (veja LICENSE.txt).
*/
/// Troca as respostas prontas da Observação pelas 3 do padrão.
/// Roda uma única vez em cada computador (o PocketBase registra as migrações já aplicadas).
/// Se as 3 já estiverem cadastradas, não apaga nada.
migrate((app) => {
  const PADRAO = [
    "O estudante não frequentou o CMEI durante este trimestre, o que impossibilitou a realização de observações e registros acerca de seu desenvolvimento.",
    "O estudante apresentou baixa frequência durante o trimestre, o que limitou as possibilidades de observação contínua e acompanhamento mais aprofundado do seu desenvolvimento.",
    "Estudante acompanhado por professor(a) de Apoio Educacional Especializado.",
  ];
  const norm = (t) => String(t || "").replace(/\s+/g, " ").trim().toLowerCase();

  const atuais = app.findAllRecords("obs_prontas");
  const textos = atuais.map((r) => norm(r.get("texto")));
  if (PADRAO.every((t) => textos.includes(norm(t)))) return;

  // As observações já escritas nos pareceres não mudam: o texto foi copiado para cada aluno.
  atuais.forEach((r) => app.delete(r));
  const col = app.findCollectionByNameOrId("obs_prontas");
  PADRAO.forEach((t, i) => {
    const r = new Record(col);
    r.set("texto", t); r.set("ordem", i + 1);
    app.save(r);
  });
}, (app) => {
  // sem volta: as respostas antigas não são recriadas
});
