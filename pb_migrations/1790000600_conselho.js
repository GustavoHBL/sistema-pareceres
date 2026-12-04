/*
  Sistema de Pareceres - Educação Infantil
  © 2026 GustavoHBL. Todos os direitos reservados.
  Desenvolvido por GustavoHBL - https://github.com/GustavoHBL/sistema-pareceres
  Uso, cópia, modificação ou distribuição somente com autorização do autor (veja LICENSE.txt).
*/
/// Conselho (ficha do pré-conselho) + período da turma (Manhã/Tarde)
migrate((app) => {
  // turma: período Manhã / Tarde (campo "turno" no banco, para não confundir com os trimestres)
  const turmas = app.findCollectionByNameOrId("turmas");
  turmas.fields.add(new SelectField({ name: "turno", maxSelect: 1, values: ["Manhã", "Tarde"] }));
  app.save(turmas);

  const pessoas = app.findCollectionByNameOrId("pessoas");
  const alunos = app.findCollectionByNameOrId("alunos");
  const pub = { listRule: "", viewRule: "", createRule: "", updateRule: "", deleteRule: "" };
  const ts = [
    { type: "autodate", name: "created", onCreate: true, onUpdate: false },
    { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
  ];
  const rel = (name, col, opts) => Object.assign({ type: "relation", name: name, collectionId: col.id, maxSelect: 1, cascadeDelete: false }, opts || {});
  const txt = (name) => ({ type: "text", name: name, max: 100000 });

  app.save(new Collection(Object.assign({
    type: "base", name: "conselhos",
    fields: [
      rel("turma", turmas, { required: true }),
      txt("periodo"), { type: "date", name: "data" }, txt("cidade"),
      txt("desenvolvimento"),
      rel("professores", pessoas, { maxSelect: 50 }),
      rel("diretora", pessoas), rel("coordenadora", pessoas), rel("orientadora", pessoas),
    ].concat(ts),
  }, pub)));
  const conselhos = app.findCollectionByNameOrId("conselhos");

  app.save(new Collection(Object.assign({
    type: "base", name: "conselho_alunos",
    fields: [
      rel("conselho", conselhos, { required: true, cascadeDelete: true }),
      rel("aluno", alunos, { required: true, cascadeDelete: true }),
      txt("faltas"),
      txt("afetividade"), txt("cognitiva"), txt("linguagem"), txt("psicomotora"),
      txt("situacao"),
    ].concat(ts),
  }, pub)));
}, (app) => {
  ["conselho_alunos", "conselhos"].forEach((n) => { try { app.delete(app.findCollectionByNameOrId(n)); } catch (e) {} });
  try {
    const t = app.findCollectionByNameOrId("turmas");
    t.fields.removeByName("turno");
    app.save(t);
  } catch (e) {}
});
