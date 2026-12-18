import { describe, expect, it } from 'vitest';
import { getYouTubeId, parseCsvRows, splitSlides } from '../materialContent';

describe('splitSlides', () => {
  it('splits "SLIDE n - Title" notes into separate slides', () => {
    const slides = splitSlides(
      'SLIDE 1 - What AI changes\nModels read text.\n\nSLIDE 2 - The three goals\n- Confidentiality\nSlide 3: Trust\nCheck each step.'
    );
    expect(slides).toEqual([
      { title: 'What AI changes', body: 'Models read text.' },
      { title: 'The three goals', body: '- Confidentiality' },
      { title: 'Trust', body: 'Check each step.' },
    ]);
  });

  it('keeps ordinary text as one page', () => {
    expect(splitSlides('A study guide.\nThe slide 1 deck is optional.')).toEqual([]);
    expect(splitSlides('SLIDE 1 - Only one')).toEqual([]);
    expect(splitSlides(null)).toEqual([]);
  });
});

describe('getYouTubeId', () => {
  it('reads watch, short and embed links', () => {
    expect(getYouTubeId('https://www.youtube.com/watch?v=rAEqP9VEhe8')).toBe('rAEqP9VEhe8');
    expect(getYouTubeId('https://youtu.be/rAEqP9VEhe8?t=30')).toBe('rAEqP9VEhe8');
    expect(getYouTubeId('https://www.youtube.com/embed/rAEqP9VEhe8')).toBe('rAEqP9VEhe8');
  });

  it('ignores other sites and malformed ids', () => {
    expect(getYouTubeId('https://vimeo.com/123')).toBeNull();
    expect(getYouTubeId('https://youtube.com.evil.test/watch?v=rAEqP9VEhe8')).toBeNull();
    expect(getYouTubeId('https://www.youtube.com/watch?v=<script>')).toBeNull();
    expect(getYouTubeId('not a url')).toBeNull();
  });
});

describe('parseCsvRows', () => {
  it('keeps commas and quotes inside quoted cells', () => {
    expect(parseCsvRows('pin,signal\n1,VCC\n3,"SDA, data"\n4,"say ""hi"""\n')).toEqual([
      ['pin', 'signal'],
      ['1', 'VCC'],
      ['3', 'SDA, data'],
      ['4', 'say "hi"'],
    ]);
  });

  it('handles CRLF, line breaks inside quotes, blank lines and a row limit', () => {
    expect(parseCsvRows('a,b\r\n\r\n"two\nlines",x\r\nlast,row')).toEqual([
      ['a', 'b'],
      ['two\nlines', 'x'],
      ['last', 'row'],
    ]);
    expect(parseCsvRows('1\n2\n3\n4', 2)).toEqual([['1'], ['2']]);
  });
});
