import { financeEstimate } from '../../../../../packages/api-client/finance';
import type { PrintCompany } from './finance-print';
import { readTenderXml, type TenderRow } from './tender-import';

const inputNamespace = 'http://www.gaeb.de/GAEB_DA_XML/DA83/3.3';
const outputNamespace = 'http://www.gaeb.de/GAEB_DA_XML/DA84/3.3';
function get(node: Element | undefined, name: string) {
  return Array.from(node?.children ?? []).find((child) => child.localName === name);
}
const content = (node: Element | undefined, name: string) =>
  get(node, name)?.textContent?.trim() ?? '';
const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const tag = (name: string, value: string) =>
  value ? '<' + name + '>' + escapeXml(value) + '</' + name + '>' : '';
function id(node: Element, attribute: 'ID' | 'RNoPart') {
  const value = node.getAttribute(attribute);
  if (!value) throw Error('In der X83 fehlt eine GAEB-Positions- oder Bereichskennung.');
  return ' ' + attribute + '="' + escapeXml(value) + '"';
}
const sum = (rows: TenderRow[]) => {
  const total = financeEstimate(rows);
  if (!total) throw Error('Die Angebotssummen konnten nicht berechnet werden.');
  return '<Totals>' + tag('Total', total.net) + '</Totals>';
};
const numeric = (value: string) => value.trim().replace(',', '.');

export function exportGaebOffer(
  xml: string,
  rows: TenderRow[],
  bidder: PrintCompany,
  date: string,
) {
  const originals = readTenderXml(xml);
  const source = new DOMParser().parseFromString(xml, 'application/xml').documentElement;
  const award = get(source, 'Award');
  const awardInfo = get(award, 'AwardInfo');
  const boq = get(award, 'BoQ');
  const info = get(boq, 'BoQInfo');
  const body = get(boq, 'BoQBody');
  if (
    source.namespaceURI !== inputNamespace ||
    content(award, 'DP') !== '83' ||
    content(get(source, 'GAEBInfo'), 'VersDate') !== '2021-05' ||
    !boq ||
    !info ||
    !body
  )
    throw Error(
      'Der X84-Export unterstützt einfache Leistungsverzeichnisse aus X83 3.3 (2021-05).',
    );
  if (content(awardInfo, 'Cur') && content(awardInfo, 'Cur') !== 'EUR')
    throw Error('Der X84-Export unterstützt EUR-Angebote.');
  if (
    source.querySelector(
      'QtyTBD, QtySplit, Provis, Altn, MarkupItem, UPBkdn, BidderText, ItemTable, LotGrp',
    ) ||
    rows.length !== originals.length ||
    rows.some(
      (row, i) =>
        row.position !== originals[i]?.position ||
        row.unit !== originals[i]?.unit ||
        Number(numeric(row.quantity)) !== Number(numeric(originals[i]!.quantity)),
    )
  )
    throw Error(
      'Für X84 müssen die ausgeschriebenen Positionen, Einheiten und Mengen vollständig aus der X83 übernommen werden.',
    );
  const bidderName = (bidder.legal_name || bidder.name || '').trim();
  const address = [bidder.address_line_1, bidder.postal_code, bidder.city].map(
    (value) => value?.trim() ?? '',
  );
  if (
    !bidderName ||
    address.some((value, i) => !value || value.length > (i === 1 ? 20 : 40)) ||
    bidderName.length > 80 ||
    bidder.country_code !== 'DE'
  )
    throw Error(
      'Für X84 bitte einen vollständigen deutschen Firmennamen und eine passende Anschrift hinterlegen.',
    );
  const breakdown = Array.from(info.children).filter((child) => child.localName === 'BoQBkdn');
  if (!content(info, 'Name') || !breakdown.length)
    throw Error('Name und Gliederung des Leistungsverzeichnisses fehlen in der X83.');
  const breakdownXml = breakdown
    .map(
      (level) =>
        '<BoQBkdn>' +
        ['Type', 'Length', 'Num'].map((name) => tag(name, content(level, name))).join('') +
        '</BoQBkdn>',
    )
    .join('');
  let index = 0;
  function bodyXml(container: Element): string {
    return (
      '<BoQBody>' +
      Array.from(container.children)
        .map((child) => {
          if (child.localName === 'BoQCtgy') {
            const nested = get(child, 'BoQBody');
            if (!nested) throw Error('Die X83 enthält einen nicht unterstützten leeren Bereich.');
            const start = index;
            const contents = bodyXml(nested);
            return (
              '<BoQCtgy' +
              id(child, 'ID') +
              id(child, 'RNoPart') +
              '>' +
              contents +
              sum(rows.slice(start, index)) +
              '</BoQCtgy>'
            );
          }
          if (child.localName === 'Itemlist') {
            return (
              '<Itemlist>' +
              Array.from(child.children)
                .filter((item) => item.localName === 'Item')
                .map((item) => {
                  const row = rows[index++];
                  if (!row) throw Error('Eine ausgeschriebene Position fehlt.');
                  const total = financeEstimate([row]);
                  if (!total?.net || row.unit_net_price.trim().length > 14)
                    throw Error('Ein Einzelpreis ist ungültig.');
                  return (
                    '<Item' +
                    id(item, 'ID') +
                    id(item, 'RNoPart') +
                    '>' +
                    tag('UP', numeric(row.unit_net_price)) +
                    tag('IT', total.net) +
                    '</Item>'
                  );
                })
                .join('') +
              '</Itemlist>'
            );
          }
          return '';
        })
        .join('') +
      '</BoQBody>'
    );
  }
  const structure = bodyXml(body);
  if (index !== rows.length)
    throw Error('Das Leistungsverzeichnis enthält eine nicht unterstützte Gliederung.');
  const project = get(source, 'PrjInfo');
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<GAEB xmlns="' +
    outputNamespace +
    '"><GAEBInfo><Version>3.3</Version><VersDate>2021-05</VersDate>' +
    tag('Date', date) +
    '<ProgSystem>ReluvoAI</ProgSystem></GAEBInfo>' +
    (content(project, 'NamePrj')
      ? '<PrjInfo>' +
        ['NamePrj', 'PrjID', 'LblPrj'].map((name) => tag(name, content(project, name))).join('') +
        '</PrjInfo>'
      : '') +
    '<Award><DP>84</DP><AwardInfo>' +
    tag('BoQID', content(awardInfo, 'BoQID')) +
    '<Cur>EUR</Cur><CurLbl>Euro</CurLbl></AwardInfo>' +
    '<CTR><Address>' +
    tag('Name1', bidderName.slice(0, 40)) +
    tag('Name2', bidderName.slice(40)) +
    tag('Street', address[0]!) +
    tag('PCode', address[1]!) +
    tag('City', address[2]!) +
    '</Address><CntryType>EEA</CntryType></CTR><BoQ' +
    id(boq, 'ID') +
    '><BoQInfo>' +
    tag('Name', content(info, 'Name')) +
    breakdownXml +
    sum(rows) +
    '</BoQInfo>' +
    structure +
    '</BoQ></Award></GAEB>'
  );
}
