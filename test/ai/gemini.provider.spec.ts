import { ConfigService } from '@nestjs/config';
import { GoogleGenAI } from '@google/genai';
import { GeminiProvider } from 'src/ai/providers/gemini.provider';

jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn().mockImplementation(() => ({
    models: {
      generateContent: jest.fn(),
    },
  })),
}));

describe('GeminiProvider', () => {
  const apiKey = 'test-gemini-api-key';
  const config = {
    getOrThrow: jest.fn().mockReturnValue(apiKey),
    get: jest.fn((_key: string, fallback?: string) => fallback),
  } as unknown as ConfigService;

  beforeEach(() => {
    jest.clearAllMocks();
    (config.getOrThrow as jest.Mock).mockReturnValue(apiKey);
    (config.get as jest.Mock).mockImplementation((_key: string, fallback?: string) => fallback);
  });

  it('uses the model from GEMINI_MODEL when it is set', () => {
    (config.get as jest.Mock).mockImplementation((key: string, fallback?: string) =>
      key === 'GEMINI_MODEL' ? 'gemini-3.6-flash' : fallback
    );

    const provider = new GeminiProvider(config);

    expect(config.get).toHaveBeenCalledWith('GEMINI_MODEL', 'gemini-3.8-flash');
    expect(provider.modelName).toBe('gemini-3.6-flash');
  });

  it('initializes the SDK with the configured API key', () => {
    new GeminiProvider(config);

    expect(config.getOrThrow).toHaveBeenCalledWith('GEMINI_API_KEY');
    expect(GoogleGenAI).toHaveBeenCalledWith({ apiKey, httpOptions: { timeout: 180000 } });
  });

  it('requests a structured evaluation from the configured model', async () => {
    const provider = new GeminiProvider(config);
    const client = (GoogleGenAI as jest.Mock).mock.results[0].value;
    client.models.generateContent.mockResolvedValue({
      text: JSON.stringify({
        totalScore: 4.5,
        generalFeedback: 'Buen trabajo.',
        detailedFeedback: [],
      }),
    });

    await expect(provider.evaluateSubmission('Contenido', [], 'Ensayo final')).resolves.toEqual({
      totalScore: 4.5,
      generalFeedback: 'Buen trabajo.',
      detailedFeedback: [],
    });
    expect(client.models.generateContent).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'gemini-3.8-flash',
        config: expect.objectContaining({ responseMimeType: 'application/json' }),
      })
    );
  });
});
