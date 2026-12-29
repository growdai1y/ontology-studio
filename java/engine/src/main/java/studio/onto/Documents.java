package studio.onto;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.*;
import javax.xml.parsers.*;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;
import org.w3c.dom.*;

final class Documents {
  final List<OntologyEngine.Row> records = new ArrayList<>();
  final Map<String, byte[]> parts = new HashMap<>();
  final String filename;

  Documents(String filename) {
    this.filename = filename;
  }

  int chars = 0;

  void row(String location, List<String> cells) {
    if (cells.stream().allMatch(String::isBlank)) return;
    for (var cell : cells) chars += cell.length();
    if (records.size() >= 5000 || chars > 500000 || cells.size() > 256)
      throw new IllegalArgumentException("문서 한도 초과 (5,000행, 50만 자, 256열)");
    records.add(new OntologyEngine.Row(filename, location, List.copyOf(cells)));
  }

  static List<Element> all(Element root, String name) {
    var list = root.getElementsByTagNameNS("*", name);
    var result = new ArrayList<Element>();
    for (int i = 0; i < list.getLength(); i++) result.add((Element) list.item(i));
    return result;
  }

  static String text(Element root, String name) {
    var b = new StringBuilder();
    for (var el : all(root, name)) b.append(el.getTextContent());
    return b.toString().strip();
  }

  Element xml(String path) throws Exception {
    if (!parts.containsKey(path)) throw new IOException("문서 내부 항목이 없습니다.");
    var f = DocumentBuilderFactory.newInstance();
    f.setNamespaceAware(true);
    f.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
    f.setFeature("http://javax.xml.XMLConstants/feature/secure-processing", true);
    f.setAttribute("http://javax.xml.XMLConstants/property/accessExternalDTD", "");
    f.setAttribute("http://javax.xml.XMLConstants/property/accessExternalSchema", "");
    return f.newDocumentBuilder()
        .parse(new ByteArrayInputStream(parts.get(path)))
        .getDocumentElement();
  }

  void office(byte[] input) throws Exception {
    int count = 0, remaining = 24 * 1024 * 1024;
    try (var zip = new ZipInputStream(new ByteArrayInputStream(input))) {
      for (ZipEntry entry; (entry = zip.getNextEntry()) != null; ) {
        byte[] content = zip.readNBytes(remaining + 1);
        remaining -= content.length;
        if (++count > 2500 || remaining < 0) throw new IOException("압축 해제 한도 초과");
        if (entry.getName().endsWith(".xml") || entry.getName().endsWith(".rels"))
          parts.put(entry.getName(), content);
      }
    }
  }

  static boolean hidden(Element el) {
    return Set.of("true", "1", "on").contains(el.getAttribute("hidden"));
  }

  static String wordText(Element el) {
    var b = new StringBuilder();
    for (var run : all(el, "r")) {
      if (!all(run, "vanish").isEmpty() || !all(run, "webHidden").isEmpty()) continue;
      for (Node c = run.getFirstChild(); c != null; c = c.getNextSibling()) {
        if (!(c instanceof Element)) continue;
        switch (c.getLocalName()) {
          case "t" -> b.append(c.getTextContent());
          case "br", "cr" -> b.append("\n");
          case "tab" -> b.append(" ");
        }
      }
    }
    return b.toString().strip();
  }

  void word() throws Exception {
    var body = all(xml("word/document.xml"), "body").get(0);
    int para = 0, table = 0;
    for (Node n = body.getFirstChild(); n != null; n = n.getNextSibling()) {
      if (!(n instanceof Element el)) continue;
      if ("p".equals(el.getLocalName())) row("본문 " + (++para) + "문단", List.of(wordText(el)));
      if ("tbl".equals(el.getLocalName())) {
        int i = 0;
        table++;
        for (var tr : all(el, "tr"))
          row(
              "표 " + table + " · " + (++i) + "행",
              all(tr, "tc").stream().map(Documents::wordText).toList());
      }
    }
  }

  void excel() throws Exception {
    var strings = new ArrayList<String>();
    if (parts.containsKey("xl/sharedStrings.xml"))
      for (var si : all(xml("xl/sharedStrings.xml"), "si")) strings.add(text(si, "t"));
    var paths = new HashMap<String, String>();
    for (var rel : all(xml("xl/_rels/workbook.xml.rels"), "Relationship")) {
      if (!rel.getAttribute("TargetMode").equals("External")) {
        var t = rel.getAttribute("Target");
        paths.put(rel.getAttribute("Id"), t.startsWith("/") ? t.substring(1) : "xl/" + t);
      }
    }
    for (var sheet : all(xml("xl/workbook.xml"), "sheet")) {
      if (List.of("hidden", "veryHidden").contains(sheet.getAttribute("state"))) continue;
      var path = paths.get(sheet.getAttribute("r:id"));
      if (path == null || !path.startsWith("xl/worksheets/")) continue;
      int i = 0;
      var document = xml(path);
      var hiddenCols = new BitSet();
      for (var col : all(document, "col"))
        if (hidden(col)) {
          int start = Integer.parseInt(col.getAttribute("min")),
              end = Integer.parseInt(col.getAttribute("max"));
          if (start > 0 && start <= 256) hiddenCols.set(start, Math.min(end, 256) + 1);
        }
      for (var r : all(document, "row")) {
        i++;
        if (hidden(r)) continue;
        var cells = new ArrayList<String>();
        for (var c : all(r, "c")) {
          int col = 0;
          for (char ch : c.getAttribute("r").toCharArray()) {
            if (ch < 'A' || ch > 'Z') break;
            col = 26 * col + ch - 'A' + 1;
            if (col > 256) throw new IOException("시트 열 한도 초과");
          }
          while (cells.size() < col - 1) cells.add("");
          String val = text(c, "v");
          if (hiddenCols.get(col == 0 ? cells.size() + 1 : col) || !all(c, "f").isEmpty()) val = "";
          else if (c.getAttribute("t").equals("s")) val = strings.get(Integer.parseInt(val));
          else if (c.getAttribute("t").equals("inlineStr")) val = text(c, "t");
          cells.add(val);
        }
        row(
            sheet.getAttribute("name")
                + " · "
                + (r.hasAttribute("r") ? r.getAttribute("r") : i)
                + "행",
            cells);
      }
    }
  }

  void parse(String type, byte[] input) throws Exception {
    if (Set.of("txt", "md", "csv", "tsv").contains(type)) {
      String data =
          StandardCharsets.UTF_8
              .newDecoder()
              .decode(java.nio.ByteBuffer.wrap(input))
              .toString()
              .replaceFirst("^\ufeff", "");
      if (data.length() > 500000) throw new IOException("50만 자 초과");
      if (type.equals("csv") || type.equals("tsv")) {
        var format =
            org.apache.commons.csv.CSVFormat.DEFAULT
                .builder()
                .setDelimiter(type.equals("csv") ? ',' : '\t')
                .setTrim(true)
                .get();
        try (var parser = format.parse(new StringReader(data))) {
          long start = 1;
          for (var rec : parser) {
            row(start + "행", rec.toList());
            start = parser.getCurrentLineNumber() + 1;
          }
        }
      } else {
        int i = 0;
        for (String line : data.split("\\R")) row((++i) + "줄", List.of(line));
      }
      return;
    }
    if (!Set.of("pdf", "docx", "xlsx").contains(type)) throw new IOException("지원하지 않는 문서 형식입니다.");
    if (type.equals("pdf")) {
      try (var pdf = Loader.loadPDF(input)) {
        if (!pdf.getCurrentAccessPermission().canExtractContent())
          throw new IOException("텍스트 추출이 제한된 PDF입니다.");
        if (pdf.getNumberOfPages() > 150) throw new IOException("PDF는 150쪽까지 허용됩니다.");
        PDFTextStripper reader = new PDFTextStripper();
        reader.setSortByPosition(true);
        for (int i = 1; i <= pdf.getNumberOfPages(); i++) {
          reader.setStartPage(i);
          reader.setEndPage(i);
          int j = 0;
          for (String line : reader.getText(pdf).split("\\R"))
            row(i + "쪽 · " + (++j) + "줄", List.of(line.strip()));
        }
      }
    } else {
      office(input);
      if (type.equals("docx")) word();
      else excel();
    }
  }
}
