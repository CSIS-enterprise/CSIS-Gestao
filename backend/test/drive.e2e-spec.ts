import { access } from 'node:fs/promises';
import TestAgent from 'supertest/lib/agent';
import {
  Contexto,
  alocar,
  criarApp,
  criarHierarquia,
  criarUsuarioLogado,
  encerrar,
} from './helpers';

const existe = (caminho: string) =>
  access(caminho)
    .then(() => true)
    .catch(() => false);

const ids = (lista: { id: string }[]) => lista.map((i) => i.id);

/// Opções do explorador no modelo do Google Drive: Lixeira, mover, cópia,
/// versões, descrição e cor.
describe('Explorador no estilo Drive', () => {
  let ctx: Contexto;

  beforeAll(async () => {
    ctx = await criarApp();
  });
  afterAll(async () => {
    await encerrar(ctx);
  });

  async function enviar(
    agente: TestAgent,
    projetoId: string,
    conteudo: string,
    nome: string,
    pastaId?: string,
  ) {
    const res = await agente
      .post(`/projetos/${projetoId}/arquivos?pastaId=${pastaId ?? 'raiz'}`)
      .attach('arquivo', Buffer.from(conteudo), nome)
      .expect(201);
    return res.body as { id: string; hash_sha256: string; nome: string };
  }

  describe('Lixeira', () => {
    it('excluir um arquivo manda para a Lixeira; restaurar traz de volta', async () => {
      const { agente, user } = await criarUsuarioLogado(ctx, 'COLABORADOR');
      const { projeto } = await criarHierarquia(ctx, user.id);
      await alocar(ctx, projeto.id, user.id);
      const arq = await enviar(agente, projeto.id, 'prova', 'prova.txt');

      await agente.delete(`/arquivos/${arq.id}`).expect(200);

      const naPasta = await agente
        .get(`/projetos/${projeto.id}/arquivos?pastaId=raiz`)
        .expect(200);
      expect(ids(naPasta.body)).not.toContain(arq.id);
      const todos = await agente
        .get(`/projetos/${projeto.id}/arquivos`)
        .expect(200);
      expect(ids(todos.body)).not.toContain(arq.id);

      const lixeira = await agente
        .get(`/projetos/${projeto.id}/lixeira`)
        .expect(200);
      expect(lixeira.body.arquivos).toEqual([
        expect.objectContaining({ id: arq.id, excluido_por_nome: user.nome }),
      ]);
      // O conteúdo continua no servidor enquanto está na Lixeira.
      const registro = await ctx.prisma.arquivo.findUniqueOrThrow({
        where: { id: arq.id },
      });
      expect(await existe(registro.caminho)).toBe(true);

      await agente.post(`/lixeira/arquivo/${arq.id}/restaurar`).expect(201);
      const devolta = await agente
        .get(`/projetos/${projeto.id}/arquivos?pastaId=raiz`)
        .expect(200);
      expect(ids(devolta.body)).toContain(arq.id);
      const vazia = await agente
        .get(`/projetos/${projeto.id}/lixeira`)
        .expect(200);
      expect(vazia.body.arquivos).toEqual([]);
    });

    it('pasta na Lixeira leva junto tudo o que tem dentro, e volta inteira', async () => {
      const { agente, user } = await criarUsuarioLogado(ctx, 'LIDER');
      const { projeto } = await criarHierarquia(ctx, user.id);
      const caso = await agente
        .post(`/projetos/${projeto.id}/pastas`)
        .send({ nome: 'Caso' })
        .expect(201);
      const fotos = await agente
        .post(`/projetos/${projeto.id}/pastas`)
        .send({ nome: 'Fotos', pastaPaiId: caso.body.id })
        .expect(201);
      const foto = await enviar(
        agente,
        projeto.id,
        'img',
        'foto.jpg',
        fotos.body.id,
      );

      await agente.delete(`/pastas/${caso.body.id}`).expect(200);

      const pastas = await agente
        .get(`/projetos/${projeto.id}/pastas?todas=true`)
        .expect(200);
      expect(ids(pastas.body)).not.toContain(caso.body.id);
      expect(ids(pastas.body)).not.toContain(fotos.body.id);
      const arquivos = await agente
        .get(`/projetos/${projeto.id}/arquivos`)
        .expect(200);
      expect(ids(arquivos.body)).not.toContain(foto.id);
      // Na Lixeira aparece só a pasta excluída, não cada coisa de dentro.
      const lixeira = await agente
        .get(`/projetos/${projeto.id}/lixeira`)
        .expect(200);
      expect(ids(lixeira.body.pastas)).toEqual([caso.body.id]);
      expect(lixeira.body.arquivos).toEqual([]);

      await agente.post(`/lixeira/pasta/${caso.body.id}/restaurar`).expect(201);
      const devolta = await agente
        .get(`/projetos/${projeto.id}/arquivos?pastaId=${fotos.body.id}`)
        .expect(200);
      expect(ids(devolta.body)).toEqual([foto.id]);
    });

    it('documento excluído também vai para a Lixeira', async () => {
      const { agente, user } = await criarUsuarioLogado(ctx, 'LIDER');
      const { projeto } = await criarHierarquia(ctx, user.id);
      const doc = await agente
        .post(`/projetos/${projeto.id}/documentos`)
        .send({ conteudo: '# Laudo' })
        .expect(201);
      await agente.delete(`/documentos/${doc.body.id}`).expect(200);
      const lista = await agente
        .get(`/projetos/${projeto.id}/documentos`)
        .expect(200);
      expect(ids(lista.body)).not.toContain(doc.body.id);
      const lixeira = await agente
        .get(`/projetos/${projeto.id}/lixeira`)
        .expect(200);
      expect(ids(lixeira.body.documentos)).toEqual([doc.body.id]);
      await agente
        .post(`/lixeira/documento/${doc.body.id}/restaurar`)
        .expect(201);
    });

    it('restaurar um arquivo cuja pasta ainda está na Lixeira devolve ele para a raiz', async () => {
      const { agente, user } = await criarUsuarioLogado(ctx, 'LIDER');
      const { projeto } = await criarHierarquia(ctx, user.id);
      const pasta = await agente
        .post(`/projetos/${projeto.id}/pastas`)
        .send({ nome: 'Antiga' })
        .expect(201);
      const arq = await enviar(agente, projeto.id, 'a', 'a.txt', pasta.body.id);
      await agente.delete(`/arquivos/${arq.id}`).expect(200);
      await agente.delete(`/pastas/${pasta.body.id}`).expect(200);

      await agente.post(`/lixeira/arquivo/${arq.id}/restaurar`).expect(201);
      const raiz = await agente
        .get(`/projetos/${projeto.id}/arquivos?pastaId=raiz`)
        .expect(200);
      expect(ids(raiz.body)).toContain(arq.id);
    });

    it('excluir para sempre é só do Admin, apaga do disco e fica registrado com o hash', async () => {
      const lider = await criarUsuarioLogado(ctx, 'LIDER');
      const admin = await criarUsuarioLogado(ctx, 'ADMIN');
      const { projeto } = await criarHierarquia(ctx, lider.user.id);
      const arq = await enviar(lider.agente, projeto.id, 'x', 'x.txt');
      const registro = await ctx.prisma.arquivo.findUniqueOrThrow({
        where: { id: arq.id },
      });

      // Só o que já está na Lixeira pode ser excluído para sempre.
      await admin.agente.delete(`/lixeira/arquivo/${arq.id}`).expect(400);
      await lider.agente.delete(`/arquivos/${arq.id}`).expect(200);
      await lider.agente.delete(`/lixeira/arquivo/${arq.id}`).expect(403);
      await admin.agente.delete(`/lixeira/arquivo/${arq.id}`).expect(200);

      expect(
        await ctx.prisma.arquivo.findUnique({ where: { id: arq.id } }),
      ).toBeNull();
      expect(await existe(registro.caminho)).toBe(false);
      const log = await ctx.prisma.logAuditoria.findFirst({
        where: { entidade_id: arq.id, acao: 'EXCLUIR_DEFINITIVO' },
      });
      expect(log?.dados_anteriores).toMatchObject({
        hash_sha256: arq.hash_sha256,
      });
    });

    it('esvaziar a Lixeira apaga para sempre tudo o que está nela, inclusive o conteúdo das pastas', async () => {
      const admin = await criarUsuarioLogado(ctx, 'ADMIN');
      const lider = await criarUsuarioLogado(ctx, 'LIDER');
      const { projeto } = await criarHierarquia(ctx, admin.user.id);
      const pasta = await admin.agente
        .post(`/projetos/${projeto.id}/pastas`)
        .send({ nome: 'Descartar' })
        .expect(201);
      const dentro = await enviar(
        admin.agente,
        projeto.id,
        'd',
        'd.txt',
        pasta.body.id,
      );
      const solto = await enviar(admin.agente, projeto.id, 's', 's.txt');
      const fica = await enviar(admin.agente, projeto.id, 'f', 'f.txt');
      await admin.agente.delete(`/pastas/${pasta.body.id}`).expect(200);
      await admin.agente.delete(`/arquivos/${solto.id}`).expect(200);

      await lider.agente.delete(`/projetos/${projeto.id}/lixeira`).expect(403);
      await admin.agente.delete(`/projetos/${projeto.id}/lixeira`).expect(200);

      const restantes = await ctx.prisma.arquivo.findMany({
        where: { projeto_id: projeto.id },
      });
      expect(ids(restantes)).toEqual([fica.id]);
      expect(
        await ctx.prisma.pasta.findUnique({ where: { id: pasta.body.id } }),
      ).toBeNull();
      expect(dentro.id).not.toBe(fica.id);
    });

    it('só quem pode excluir pode restaurar', async () => {
      const dono = await criarUsuarioLogado(ctx, 'COLABORADOR');
      const colega = await criarUsuarioLogado(ctx, 'COLABORADOR');
      const { projeto } = await criarHierarquia(ctx, dono.user.id);
      await alocar(ctx, projeto.id, dono.user.id);
      await alocar(ctx, projeto.id, colega.user.id);
      const arq = await enviar(dono.agente, projeto.id, 'p', 'p.txt');
      await dono.agente.delete(`/arquivos/${arq.id}`).expect(200);
      await colega.agente
        .post(`/lixeira/arquivo/${arq.id}/restaurar`)
        .expect(403);
    });
  });

  describe('Organizar', () => {
    it('move um arquivo para outra pasta e de volta para a raiz', async () => {
      const { agente, user } = await criarUsuarioLogado(ctx, 'LIDER');
      const { projeto } = await criarHierarquia(ctx, user.id);
      const destino = await agente
        .post(`/projetos/${projeto.id}/pastas`)
        .send({ nome: 'Destino' })
        .expect(201);
      const arq = await enviar(agente, projeto.id, 'm', 'm.txt');

      await agente
        .patch(`/arquivos/${arq.id}`)
        .send({ pastaId: destino.body.id })
        .expect(200);
      const naPasta = await agente
        .get(`/projetos/${projeto.id}/arquivos?pastaId=${destino.body.id}`)
        .expect(200);
      expect(ids(naPasta.body)).toEqual([arq.id]);
      const log = await ctx.prisma.logAuditoria.findFirst({
        where: { entidade_id: arq.id, acao: 'MOVER' },
      });
      expect(log).not.toBeNull();

      await agente
        .patch(`/arquivos/${arq.id}`)
        .send({ pastaId: null })
        .expect(200);
      const raiz = await agente
        .get(`/projetos/${projeto.id}/arquivos?pastaId=raiz`)
        .expect(200);
      expect(ids(raiz.body)).toContain(arq.id);
    });

    it('não move arquivo para pasta de outro projeto', async () => {
      const { agente, user } = await criarUsuarioLogado(ctx, 'ADMIN');
      const um = await criarHierarquia(ctx, user.id);
      const outro = await criarHierarquia(ctx, user.id);
      const alheia = await agente
        .post(`/projetos/${outro.projeto.id}/pastas`)
        .send({ nome: 'Alheia' })
        .expect(201);
      const arq = await enviar(agente, um.projeto.id, 'z', 'z.txt');
      await agente
        .patch(`/arquivos/${arq.id}`)
        .send({ pastaId: alheia.body.id })
        .expect(400);
    });

    it('fazer uma cópia cria outro arquivo, com o mesmo conteúdo e hash, no mesmo lugar', async () => {
      const { agente, user } = await criarUsuarioLogado(ctx, 'LIDER');
      const { projeto } = await criarHierarquia(ctx, user.id);
      const arq = await enviar(agente, projeto.id, 'original', 'laudo.pdf');

      const copia = await agente.post(`/arquivos/${arq.id}/copia`).expect(201);
      expect(copia.body).toMatchObject({
        nome: 'Cópia de laudo.pdf',
        hash_sha256: arq.hash_sha256,
      });
      expect(copia.body.id).not.toBe(arq.id);
      const baixado = await agente
        .get(`/arquivos/${copia.body.id}/download`)
        .buffer(true)
        .expect(200);
      expect(baixado.body.toString()).toBe('original');
      // Apagar a cópia não mexe no original.
      await agente.delete(`/arquivos/${copia.body.id}`).expect(200);
      await agente.get(`/arquivos/${arq.id}/download`).expect(200);
    });

    it('descrição no arquivo e na pasta, e cor na pasta', async () => {
      const { agente, user } = await criarUsuarioLogado(ctx, 'LIDER', 'Dona');
      const { projeto } = await criarHierarquia(ctx, user.id);
      const pasta = await agente
        .post(`/projetos/${projeto.id}/pastas`)
        .send({ nome: 'Colorida' })
        .expect(201);
      const arq = await enviar(agente, projeto.id, 'c', 'c.txt');

      await agente
        .patch(`/pastas/${pasta.body.id}`)
        .send({ cor: '#e8453c', descricao: 'Material do cliente' })
        .expect(200);
      await agente
        .patch(`/pastas/${pasta.body.id}`)
        .send({ cor: 'vermelho' })
        .expect(400);
      await agente
        .patch(`/arquivos/${arq.id}`)
        .send({ descricao: 'Extraído do celular' })
        .expect(200);

      const pastas = await agente
        .get(`/projetos/${projeto.id}/pastas`)
        .expect(200);
      expect(pastas.body).toEqual([
        expect.objectContaining({
          cor: '#e8453c',
          descricao: 'Material do cliente',
          criado_por_nome: 'Dona',
        }),
      ]);
      const arquivo = await agente.get(`/arquivos/${arq.id}`).expect(200);
      expect(arquivo.body.descricao).toBe('Extraído do celular');
    });
  });

  describe('Versões', () => {
    it('nova versão: o arquivo continua o mesmo, a anterior fica guardada com o hash e pode ser baixada', async () => {
      const { agente, user } = await criarUsuarioLogado(ctx, 'LIDER');
      const { projeto } = await criarHierarquia(ctx, user.id);
      const arq = await enviar(agente, projeto.id, 'versão 1', 'relatorio.txt');

      const nova = await agente
        .post(`/arquivos/${arq.id}/versoes`)
        .attach('arquivo', Buffer.from('versão 2'), 'relatorio-final.txt')
        .expect(201);
      expect(nova.body).toMatchObject({ id: arq.id, versao: 2 });
      expect(nova.body.hash_sha256).not.toBe(arq.hash_sha256);

      const atual = await agente
        .get(`/arquivos/${arq.id}/download`)
        .buffer(true)
        .expect(200);
      expect(atual.body.toString()).toBe('versão 2');

      const versoes = await agente
        .get(`/arquivos/${arq.id}/versoes`)
        .expect(200);
      expect(versoes.body).toEqual([
        expect.objectContaining({ numero: 1, hash_sha256: arq.hash_sha256 }),
      ]);
      expect(versoes.body[0].caminho).toBeUndefined();
      const antiga = await agente
        .get(`/arquivos/${arq.id}/versoes/${versoes.body[0].id}/download`)
        .buffer(true)
        .expect(200);
      expect(antiga.body.toString()).toBe('versão 1');

      const log = await ctx.prisma.logAuditoria.findFirst({
        where: { entidade_id: arq.id, acao: 'NOVA_VERSAO' },
      });
      expect(log?.dados_anteriores).toMatchObject({
        hash_sha256: arq.hash_sha256,
      });
    });

    it('arquivo anexado a uma entrega não recebe nova versão (mudaria o que foi revisado)', async () => {
      const { agente, user } = await criarUsuarioLogado(ctx, 'LIDER');
      const { projeto } = await criarHierarquia(ctx, user.id);
      const coluna = await ctx.prisma.coluna.findFirstOrThrow({
        where: { projeto_id: projeto.id },
      });
      const missao = await ctx.prisma.missao.create({
        data: { projeto_id: projeto.id, coluna_id: coluna.id, titulo: 'M' },
      });
      const entrega = await ctx.prisma.entrega.create({
        data: { missao_id: missao.id, autor_id: user.id },
      });
      const arq = await enviar(agente, projeto.id, 'e', 'e.txt');
      await ctx.prisma.arquivo.update({
        where: { id: arq.id },
        data: { entrega_id: entrega.id },
      });
      await agente
        .post(`/arquivos/${arq.id}/versoes`)
        .attach('arquivo', Buffer.from('trocado'), 'e.txt')
        .expect(409);
    });
  });
});
