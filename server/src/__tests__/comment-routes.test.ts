import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const fakeService = {
  listLatestCommentDates: vi.fn(),
  listComments: vi.fn(),
  createComment: vi.fn(),
  updateComment: vi.fn(),
  deleteComment: vi.fn(),
};

vi.mock('../services/comment-service.js', () => ({
  createCommentService: vi.fn(() => fakeService),
}));

vi.mock('../lib/prisma-client.js', () => ({ prisma: {} }));

const { createCommentRouter } = await import('../routes/comment-routes.js');

function buildApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use('/api', createCommentRouter());
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: message });
  });
  return app;
}

const commentRecord = {
  id: 'cmt-1',
  investmentId: 'inv-1',
  content: 'Quarterly thesis note',
  createdAt: '2026-04-10T10:00:00.000Z',
  updatedAt: '2026-04-10T10:00:00.000Z',
};

beforeEach(() => vi.clearAllMocks());

describe('comment routes', () => {
  it('returns latest comment dates and comments for an investment', async () => {
    fakeService.listLatestCommentDates.mockResolvedValueOnce({ 'inv-1': commentRecord.updatedAt });
    fakeService.listComments.mockResolvedValueOnce([commentRecord]);
    const app = buildApp();

    const datesRes = await request(app).get('/api/investments/comment-dates');
    const listRes = await request(app).get('/api/investments/inv-1/comments');

    expect(datesRes.status).toBe(200);
    expect(datesRes.body).toEqual({ 'inv-1': commentRecord.updatedAt });
    expect(listRes.status).toBe(200);
    expect(listRes.body).toEqual([commentRecord]);
    expect(fakeService.listComments).toHaveBeenCalledWith('inv-1');
  });

  it('creates a comment, validates content, and maps missing investment to 404', async () => {
    fakeService.createComment.mockResolvedValueOnce(commentRecord);
    const app = buildApp();

    const created = await request(app)
      .post('/api/investments/inv-1/comments')
      .send({ content: 'Quarterly thesis note' });
    expect(created.status).toBe(201);
    expect(created.body).toEqual(commentRecord);

    const invalid = await request(app)
      .post('/api/investments/inv-1/comments')
      .send({ content: '' });
    expect(invalid.status).toBe(400);

    fakeService.createComment.mockRejectedValueOnce(new Error('Investment with id "missing" not found'));
    const notFound = await request(app)
      .post('/api/investments/missing/comments')
      .send({ content: 'Note' });
    expect(notFound.status).toBe(404);
  });

  it('updates a comment, validates content, and maps wrong investment to 404', async () => {
    fakeService.updateComment.mockResolvedValueOnce({ ...commentRecord, content: 'Updated note' });
    const app = buildApp();

    const updated = await request(app)
      .put('/api/investments/inv-1/comments/cmt-1')
      .send({ content: 'Updated note' });
    expect(updated.status).toBe(200);
    expect(updated.body.content).toBe('Updated note');

    const tooLong = await request(app)
      .put('/api/investments/inv-1/comments/cmt-1')
      .send({ content: 'x'.repeat(10001) });
    expect(tooLong.status).toBe(400);

    fakeService.updateComment.mockRejectedValueOnce(
      new Error('Comment with id "cmt-1" not found for this investment'),
    );
    const wrongOwner = await request(app)
      .put('/api/investments/inv-2/comments/cmt-1')
      .send({ content: 'Updated note' });
    expect(wrongOwner.status).toBe(404);
  });

  it('deletes a comment and maps missing comment to 404', async () => {
    fakeService.deleteComment.mockResolvedValueOnce(undefined);
    const app = buildApp();

    const deleted = await request(app).delete('/api/investments/inv-1/comments/cmt-1');
    expect(deleted.status).toBe(204);
    expect(fakeService.deleteComment).toHaveBeenCalledWith('inv-1', 'cmt-1');

    fakeService.deleteComment.mockRejectedValueOnce(
      new Error('Comment with id "cmt-1" not found for this investment'),
    );
    const notFound = await request(app).delete('/api/investments/inv-2/comments/cmt-1');
    expect(notFound.status).toBe(404);
  });
});
