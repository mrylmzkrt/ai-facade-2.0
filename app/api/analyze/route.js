import OpenAI from 'openai';
import { NextResponse } from 'next/server';
import { buildDxf, buildSvg, normalizeFacade } from '../../../lib/dxf.js';

export const runtime = 'nodejs';
export const maxDuration = 60;

const facadeSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['canvas', 'facade_outline', 'lines', 'openings', 'columns', 'notes'],
  properties: {
    canvas: {
      type: 'object',
      additionalProperties: false,
      required: ['widthMeters', 'heightMeters'],
      properties: {
        widthMeters: { type: 'number' },
        heightMeters: { type: 'number' }
      }
    },
    facade_outline: {
      type: 'array',
      minItems: 4,
      maxItems: 18,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['x', 'y'],
        properties: {
          x: { type: 'number' },
          y: { type: 'number' }
        }
      }
    },
    lines: {
      type: 'array',
      maxItems: 260,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['layer', 'x1', 'y1', 'x2', 'y2', 'weight'],
        properties: {
          layer: {
            type: 'string',
            enum: [
              'A-FACADE-OUTLINE',
              'A-FLOOR-LINE',
              'A-AXIS',
              'A-COLUMN',
              'A-BALCONY-RAILING',
              'A-ORNAMENT-SIMPLIFIED'
            ]
          },
          x1: { type: 'number' },
          y1: { type: 'number' },
          x2: { type: 'number' },
          y2: { type: 'number' },
          weight: { type: 'number' }
        }
      }
    },
    openings: {
      type: 'array',
      maxItems: 140,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['type', 'x', 'y', 'w', 'h', 'arch', 'label'],
        properties: {
          type: { type: 'string', enum: ['window', 'door'] },
          x: { type: 'number' },
          y: { type: 'number' },
          w: { type: 'number' },
          h: { type: 'number' },
          arch: { type: 'boolean' },
          label: { type: 'string' }
        }
      }
    },
    columns: {
      type: 'array',
      maxItems: 40,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['x', 'y', 'w', 'h'],
        properties: {
          x: { type: 'number' },
          y: { type: 'number' },
          w: { type: 'number' },
          h: { type: 'number' }
        }
      }
    },
    notes: {
      type: 'array',
      maxItems: 10,
      items: { type: 'string' }
    }
  }
};

function safeJsonParse(text) {
  try { return JSON.parse(text); } catch (_) {}
  const match = String(text || '').match(/\{[\s\S]*\}/);
  if (match) return JSON.parse(match[0]);
  throw new Error('AI response was not valid JSON.');
}

function makeFallback(widthMeters, heightMeters) {
  return {
    canvas: { widthMeters, heightMeters },
    facade_outline: [
      { x: 0.02, y: 0.06 }, { x: 0.98, y: 0.06 }, { x: 0.98, y: 0.96 }, { x: 0.02, y: 0.96 }
    ],
    lines: [
      { layer: 'A-FLOOR-LINE', x1: 0.03, y1: 0.38, x2: 0.97, y2: 0.38, weight: 2 },
      { layer: 'A-FLOOR-LINE', x1: 0.03, y1: 0.68, x2: 0.97, y2: 0.68, weight: 2 },
      { layer: 'A-AXIS', x1: 0.5, y1: 0.06, x2: 0.5, y2: 0.96, weight: 1 }
    ],
    openings: [],
    columns: [],
    notes: ['Fallback geometry only. Add OPENAI_API_KEY for semantic facade detection.']
  };
}

function clampPayloadString(s, max = 12_000_000) {
  if (!s || typeof s !== 'string') return '';
  return s.length > max ? s.slice(0, max) : s;
}

export async function POST(req) {
  try {
    const body = await req.json();
    const imageDataUrl = clampPayloadString(body.imageDataUrl);
    const widthMeters = Number(body.widthMeters) > 0 ? Number(body.widthMeters) : 12;
    const heightMeters = Number(body.heightMeters) > 0 ? Number(body.heightMeters) : Math.max(4, widthMeters * 0.55);
    const detailLevel = ['clean', 'detailed', 'historic'].includes(body.detailLevel) ? body.detailLevel : 'clean';
    const corners = Array.isArray(body.corners) ? body.corners.slice(0, 4) : [];

    if (!imageDataUrl.startsWith('data:image/')) {
      return NextResponse.json({ error: 'Geçerli bir görsel yüklenmedi.' }, { status: 400 });
    }

    if (!process.env.OPENAI_API_KEY) {
      const data = makeFallback(widthMeters, heightMeters);
      return NextResponse.json({
        data,
        svg: buildSvg(data),
        dxf: buildDxf(data, widthMeters, heightMeters),
        warning: 'OPENAI_API_KEY tanımlı değil. Bu yüzden yalnızca test/fallback geometrisi üretildi.'
      });
    }

    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const model = process.env.OPENAI_MODEL || 'gpt-5.4-mini';

    const prompt = `
You are an architectural facade-to-CAD extraction engine.
Analyze the uploaded facade image and create a clean, editable 2D CAD base drawing.

User-defined output size:
- widthMeters: ${widthMeters}
- heightMeters: ${heightMeters}
- detailLevel: ${detailLevel}

The user selected facade corners in image-normalized coordinates in this order if available: top-left, top-right, bottom-right, bottom-left.
Corners: ${JSON.stringify(corners)}

Return only orthographic/elevation-like geometry in normalized coordinates, where x=0 is left, x=1 is right, y=0 is top, y=1 is bottom after perspective correction.

Rules:
1. Do NOT trace every texture pixel, stone joint, shadow, tree branch, grass, people, cars, sky, reflections, or image noise.
2. Detect architectural elements: overall facade outline, roof/parapet outline, floor lines, vertical axes, windows, doors, balcony/railing lines, main columns, and strong ornament/silhouette lines.
3. Use rectangles for windows/doors when possible. Use arch=true for arched openings.
4. Reconstruct partially occluded windows/doors when symmetry and facade rhythm make it likely.
5. Snap most facade lines to horizontal/vertical unless a roof pediment, stair, or sloped element is clearly visible.
6. For historic facades: simplify ornament into a limited number of meaningful CAD guide lines, not dense decorative hatching.
7. Keep the output clean enough for AutoCAD/Rhino manual cleanup. It is a base drawing, not a raster trace.
8. Coordinates must be between 0 and 1. Avoid duplicates and tiny elements.

Layer guidance:
- A-FACADE-OUTLINE: outer contour, roof/parapet/pediment outline
- A-FLOOR-LINE: major horizontal levels, cornices, sill bands
- A-AXIS: symmetry/structural axes
- A-COLUMN: column center/detail guide lines
- A-BALCONY-RAILING: balcony and railing guides
- A-ORNAMENT-SIMPLIFIED: only major ornament/silhouette guides
`.trim();

    const response = await client.responses.create({
      model,
      input: [
        {
          role: 'system',
          content: [
            { type: 'input_text', text: 'Return precise, minimal, valid JSON following the schema. No prose.' }
          ]
        },
        {
          role: 'user',
          content: [
            { type: 'input_text', text: prompt },
            { type: 'input_image', image_url: imageDataUrl, detail: 'high' }
          ]
        }
      ],
      text: {
        format: {
          type: 'json_schema',
          name: 'facade_cad_schema',
          schema: facadeSchema,
          strict: true
        }
      },
      max_output_tokens: 12000
    });

    const outputText = response.output_text || response.output?.map(item => item.content?.map(c => c.text || '').join('\n')).join('\n') || '';
    const rawData = safeJsonParse(outputText);
    const data = normalizeFacade(rawData, widthMeters, heightMeters);
    const svg = buildSvg(data);
    const dxf = buildDxf(data, widthMeters, heightMeters);

    return NextResponse.json({ data, svg, dxf });
  } catch (error) {
    console.error(error);
    return NextResponse.json({
      error: error?.message || 'Analiz sırasında bilinmeyen hata oluştu.'
    }, { status: 500 });
  }
}
