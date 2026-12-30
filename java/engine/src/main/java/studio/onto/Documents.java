package studio.onto;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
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

  // XLSX columns run from A to XFD (the file format maximum).
  static final int XFD = 16384;

  void row(String location, List<String> cells) {
    if (cells.stream().allMatch(String::isBlank)) return;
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

  void office(File input) throws Exception {
    // Ignore media and other unrelated members without inflating them. Reserve
    // heap for the XML DOM and reject unsafe expansion before allocating it.
    long budget = Runtime.getRuntime().maxMemory() / 12;
    try (var zip = new ZipFile(input)) {
      for (var entries = zip.entries(); entries.hasMoreElements();) {
        var entry = entries.nextElement();
        var name = entry.getName();
        if (!Set.of("word/document.xml", "xl/sharedStrings.xml", "xl/workbook.xml",
            "xl/_rels/workbook.xml.rels").contains(name)
            && !(name.startsWith("xl/worksheets/") && name.endsWith(".xml"))) continue;
        long size = entry.getSize();
        if (size < 0 || size > budget || size >= Integer.MAX_VALUE)
          throw new IOException("압축 문서를 안전하게 펼칠 메모리가 부족합니다.");
        try (var stream = zip.getInputStream(entry)) {
          var content = stream.readNBytes((int)size + 1);
          if (content.length != size) throw new IOException("압축 문서의 크기 정보가 잘못되었습니다.");
          budget -= size;
          parts.put(name, content);
        }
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
          if (start > 0 && start <= XFD) hiddenCols.set(start, Math.min(end, XFD) + 1);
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
            if (col > XFD) throw new IOException("XFD 범위를 벗어난 셀 주소입니다.");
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

  void parse(String type, InputStream input) throws Exception {
    if (Set.of("txt", "md", "csv", "tsv").contains(type)) {
      var data = new BufferedReader(new InputStreamReader(input, StandardCharsets.UTF_8.newDecoder()));
      data.mark(1);
      if (data.read() != 0xfeff) data.reset();
      if (type.equals("csv") || type.equals("tsv")) {
        var format =
            org.apache.commons.csv.CSVFormat.DEFAULT
                .builder()
                .setDelimiter(type.equals("csv") ? ',' : '\t')
                .setTrim(true)
                .get();
        try (var parser = format.parse(data)) {
          long start = 1;
          for (var rec : parser) {
            row(start + "행", rec.toList());
            start = parser.getCurrentLineNumber() + 1;
          }
        }
      } else {
        int i = 0;
        for (String line; (line = data.readLine()) != null;)
          for (String part : line.split("\\R", -1)) row((++i) + "줄", List.of(part));
      }
      return;
    }
    if (!Set.of("pdf", "docx", "xlsx").contains(type)) throw new IOException("지원하지 않는 문서 형식입니다.");
    var tmp = Files.createTempFile("studio-upload-", "." + type);
    try {
      try (var out = Files.newOutputStream(tmp)) { input.transferTo(out); }
      if (type.equals("pdf")) {
        try (var pdf = Loader.loadPDF(tmp.toFile())) {
          if (!pdf.getCurrentAccessPermission().canExtractContent())
            throw new IOException("텍스트 추출이 제한된 PDF입니다.");
          var page = new StringWriter();
          PDFTextStripper reader = new PDFTextStripper() {
            @Override protected void endPage(org.apache.pdfbox.pdmodel.PDPage current) throws IOException {
              super.endPage(current);
              int j = 0;
              for (String line : page.toString().split("\\R"))
                row(getCurrentPageNo() + "쪽 · " + (++j) + "줄", List.of(line.strip()));
              page.getBuffer().setLength(0);
            }
          };
          reader.setSortByPosition(true);
          reader.writeText(pdf, page);
        }
      } else {
        office(tmp.toFile());
        if (type.equals("docx")) word();
        else excel();
      }
    } finally {
      Files.deleteIfExists(tmp);
    }
  }
}
