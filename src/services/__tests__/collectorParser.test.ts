import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeCollectorNumber,
  parseCollectorShot,
  type OcrLine,
} from '../collectorParser.ts';

function line(text: string, top: number, height = 16): OcrLine {
  return { text, top, left: 0, width: 100, height };
}

test('lê o layout 2023+ (raridade + número, SET • IDIOMA)', () => {
  const result = parseCollectorShot([
    line('R 0064', 200),
    line('BLB • EN', 220),
  ]);

  assert.deepEqual(result.info, {
    setCode: 'blb',
    collectorNumber: '64',
    rawMatch: 'BLB • 0064',
  });
  assert.equal(result.rejectReason, null);
});

test('lê o layout M15–2022 (fração + raridade)', () => {
  const result = parseCollectorShot([
    line('064/280 R', 200),
    line('DMU • EN', 220),
  ]);

  assert.equal(result.info?.setCode, 'dmu');
  assert.equal(result.info?.collectorNumber, '64');
});

test('lê a variante com número antes da raridade', () => {
  const result = parseCollectorShot([
    line('0064 R', 200),
    line('MKM • EN', 220),
  ]);

  assert.equal(result.info?.collectorNumber, '64');
});

test('lê número sozinho na linha', () => {
  const result = parseCollectorShot([
    line('1410★', 200),
    line('SLD • EN', 220),
  ]);

  assert.equal(result.info?.collectorNumber, '1410★');
});

test('ignora linhas abaixo da âncora', () => {
  const result = parseCollectorShot([
    line('R 0064', 200),
    line('BLB • EN', 220),
    line('TM & © 2024 WIZARDS OF THE COAST', 240),
  ]);

  assert.equal(result.info?.collectorNumber, '64');
});

test('aceita o número duas linhas acima da âncora', () => {
  const result = parseCollectorShot([
    line('R 0064', 180),
    line('JOHN AVON', 200),
    line('BLB • EN', 220),
  ]);

  assert.equal(result.info?.collectorNumber, '64');
});

test('lê rodapé fundido em uma única linha', () => {
  const result = parseCollectorShot([line('R 0064 BLB • EN', 200)]);

  assert.equal(result.info?.setCode, 'blb');
  assert.equal(result.info?.collectorNumber, '64');
});

test('lê a sigla na linha de baixo mesmo com bullet/idioma errados', () => {
  const result = parseCollectorShot([
    line('R 0064', 200),
    line('BLB E EN', 220),
  ]);

  assert.equal(result.info?.setCode, 'blb');
  assert.equal(result.info?.collectorNumber, '64');
});

test('rejeita número no formato PLST (SET-NÚMERO)', () => {
  const result = parseCollectorShot([
    line('CLB-662', 200),
    line('PLST • EN', 220),
  ]);

  assert.equal(result.info, null);
  assert.equal(result.rejectReason, 'unsupported_number');
});

test('não confunde o nome do ilustrador com a sigla da edição', () => {
  const result = parseCollectorShot([
    line('JOHN AVON', 200),
    line('064/280 R', 180),
  ]);

  assert.equal(result.info, null);
  assert.equal(result.rejectReason, 'no_anchor');
});

test('rejeita quando só a âncora foi lida', () => {
  const result = parseCollectorShot([line('BLB • EN', 220)]);

  assert.equal(result.info, null);
  assert.equal(result.rejectReason, 'no_number');
});

test('lê a âncora com a raridade fundida no fim da linha', () => {
  const result = parseCollectorShot([
    line('R 0064', 200),
    line('BLB • EN R', 220),
  ]);

  assert.equal(result.info?.setCode, 'blb');
  assert.equal(result.info?.collectorNumber, '64');
  assert.equal(result.candidate?.rule, 'strict');
});

test('lê a âncora com raridade e separador por espaço', () => {
  const result = parseCollectorShot([
    line('064/280', 200),
    line('BLB EN R', 220),
  ]);

  assert.equal(result.info?.setCode, 'blb');
  assert.equal(result.info?.collectorNumber, '64');
  assert.equal(result.candidate?.rule, 'strict');
});

test('aceita cada letra de raridade na cauda da âncora', () => {
  for (const rarity of ['C', 'U', 'R', 'M', 'S', 'L', 'P', 'T']) {
    const result = parseCollectorShot([
      line('R 0064', 200),
      line(`BLB • EN ${rarity}`, 220),
    ]);

    assert.equal(result.candidate?.rule, 'strict', rarity);
  }
});

test('letra de raridade fundida no idioma também é âncora estrita', () => {
  const result = parseCollectorShot([
    line('R 0064', 200),
    line('BLB • ENR', 220),
  ]);

  assert.equal(result.info?.setCode, 'blb');
  assert.equal(result.candidate?.rule, 'strict');
});

test('âncora segue estrita sem a raridade (e com pontuação na cauda)', () => {
  const plain = parseCollectorShot([
    line('R 0064', 200),
    line('BLB • EN', 220),
  ]);
  assert.equal(plain.candidate?.rule, 'strict');

  const dotted = parseCollectorShot([
    line('R 0064', 200),
    line('BLB • EN.', 220),
  ]);
  assert.equal(dotted.candidate?.rule, 'strict');
});

test('não trata cauda longa como raridade (cai para a regra frouxa)', () => {
  const longTail = parseCollectorShot([
    line('R 0064', 200),
    line('BLB • EN RARITY', 220),
  ]);
  assert.equal(longTail.candidate?.rule, 'pair');

  const wordTail = parseCollectorShot([
    line('R 0064', 200),
    line('BLB • EN XYZ', 220),
  ]);
  assert.equal(wordTail.candidate?.rule, 'pair');
});

test('âncora com raridade sem número acima é no_number, não no_anchor', () => {
  const result = parseCollectorShot([line('BLB • EN R', 220)]);

  assert.equal(result.info, null);
  assert.equal(result.rejectReason, 'no_number');
});

test('corrige O no lugar de zero', () => {
  const result = parseCollectorShot([
    line('R O064', 200),
    line('BLB • EN', 220),
  ]);

  assert.equal(result.info?.collectorNumber, '64');
});

test('baixa a caixa do sufixo (0317Z -> 317z)', () => {
  const result = parseCollectorShot([
    line('R 0317Z', 200),
    line('MH3 • EN', 220),
  ]);

  assert.equal(result.info?.collectorNumber, '317z');
});

test('prefere a âncora de texto maior quando há outra carta no recorte', () => {
  const result = parseCollectorShot([
    line('R 0064', 100, 10),
    line('BLB • EN', 120, 10),
    line('R 0125', 200, 30),
    line('FDN • EN', 230, 30),
  ]);

  assert.equal(result.info?.setCode, 'fdn');
  assert.equal(result.info?.collectorNumber, '125');
});

test('não lê texto de regras como rodapé', () => {
  assert.equal(
    parseCollectorShot([line('DEAL 3 DAMAGE TO ANY TARGET', 100)]).rejectReason,
    'no_anchor',
  );
});

test('normalizeCollectorNumber limpa zeros à esquerda e sufixos', () => {
  assert.equal(normalizeCollectorNumber('0064'), '64');
  assert.equal(normalizeCollectorNumber('0317Z'), '317z');
  assert.equal(normalizeCollectorNumber('1410★'), '1410★');
});

test('expõe os candidatos com a regra que os encontrou', () => {
  const result = parseCollectorShot([
    line('R 0064', 200),
    line('BLB • EN', 220),
  ]);

  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].rule, 'strict');
  assert.equal(result.candidates[0].number, '0064');
  assert.deepEqual(result.candidate, result.candidates[0]);
});

test('leitura frouxa também reporta a regra usada', () => {
  const result = parseCollectorShot([
    line('064/280 R', 200),
    line('DMU e EN', 220),
  ]);

  assert.equal(result.candidates[0]?.rule, 'pair');
});
