import java.io.*;
import java.nio.charset.StandardCharsets;
import org.apache.jena.graph.Graph;
import org.apache.jena.riot.*;
import org.apache.jena.shacl.*;

public final class Validate {
    private static Graph graph(String text) {
        return RDFParser.fromString(text).lang(Lang.NTRIPLES).toGraph();
    }

    public static void main(String[] args) throws IOException {
        String input = new String(System.in.readAllBytes(), StandardCharsets.UTF_8);
        int boundary = input.indexOf('\0');
        try {
            Graph data = graph(input.substring(0, boundary));
            Shapes shapes = Shapes.parse(graph(input.substring(boundary+1)));
            if (shapes.isEmpty()) throw new IllegalArgumentException("검증할 Shape이 없습니다.");
            ValidationReport report = ShaclValidator.get().validate(shapes, data);
            RDFDataMgr.write(System.out, report.getModel(), Lang.NTRIPLES);
        } catch (RuntimeException ex) {
            System.out.print("ERROR " + ex.getMessage());
        }
    }
}
