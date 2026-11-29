import { expect, test } from '@playwright/test';
import { findAudioLanguageMentions, resolveAudioLanguage } from '../src/utils/audioLanguages';

test('normalizes ISO-639-3 codes and language names', () => {
  expect(resolveAudioLanguage('hin').code).toBe('hi');
  expect(resolveAudioLanguage('हिन्दी').code).toBe('hi');
  expect(resolveAudioLanguage('Spanish').code).toBe('es');
});

test('does not guess English or invent a language for unknown tracks', () => {
  expect(resolveAudioLanguage('Audio 2').code).toBe('und');
  expect(resolveAudioLanguage('zzz').code).toBe('und');
  expect(
    resolveAudioLanguage('Unrecognized audio', {
      code: 'en',
      name: 'English',
      nativeName: 'English'
    }).code
  ).toBe('und');
  expect(
    resolveAudioLanguage('Original Audio', {
      code: 'ja',
      name: 'Japanese',
      nativeName: '日本語'
    }).code
  ).toBe('ja');
});

test('finds multiple dubbed languages mentioned in one source title', () => {
  const mentions = findAudioLanguageMentions('Enthiran Hindi and Tamil dubbed');
  expect(mentions.map(({ language }) => language.code)).toEqual(['hi', 'ta']);
});
