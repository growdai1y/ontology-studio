import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.semanticweb.HermiT.ReasonerFactory;
import org.semanticweb.owlapi.apibinding.OWLManager;
import org.semanticweb.owlapi.formats.NTriplesDocumentFormat;
import org.semanticweb.owlapi.io.StringDocumentSource;
import org.semanticweb.owlapi.model.*;
import org.semanticweb.owlapi.profiles.OWL2DLProfile;
import org.semanticweb.owlapi.reasoner.*;

public class Reason {
    static final String RDFS = "http://www.w3.org/2000/01/rdf-schema#";
    static final String TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
    static final String OWL = "http://www.w3.org/2002/07/owl#";
    final Set<List<String>> rows = new LinkedHashSet<>();
    final Map<String,Object> result = new LinkedHashMap<>();

    void record(OWLEntity subject, String predicate, OWLEntity object, String category) {
        if (object.isBuiltIn()) return;
        rows.add(List.of(subject.getIRI().toString(), predicate, object.getIRI().toString(), category));
        if (rows.size() > 50000) throw new IllegalArgumentException("결과가 50,000건을 넘었습니다.");
    }

    void classify(OWLOntology ontology, OWLReasoner reasoner) {
        boolean consistent = reasoner.isConsistent();
        result.put("consistent", consistent);
        result.put("rows", rows);
        if (!consistent) return;
        reasoner.precomputeInferences(InferenceType.CLASS_HIERARCHY,
            InferenceType.CLASS_ASSERTIONS, InferenceType.OBJECT_PROPERTY_HIERARCHY,
            InferenceType.DATA_PROPERTY_HIERARCHY);
        Set<OWLClass> impossible = reasoner.getUnsatisfiableClasses().getEntitiesMinusBottom();
        result.put("unsatisfiable", impossible.stream().map(c -> c.getIRI().toString()).sorted().toList());
        for (OWLClass cls : ontology.getClassesInSignature()) {
            if (cls.isBuiltIn() || impossible.contains(cls)) continue;
            for (OWLClass parent : reasoner.getSuperClasses(cls, false).getFlattened())
                record(cls, RDFS+"subClassOf", parent, "클래스 계층");
            for (OWLClass eq : reasoner.getEquivalentClasses(cls).getEntitiesMinus(cls))
                record(cls, OWL+"equivalentClass", eq, "동등 클래스");
        }
        Set<OWLObjectProperty> properties = ontology.getObjectPropertiesInSignature();
        for (OWLObjectProperty p : properties) {
            if (p.isBuiltIn()) continue;
            for (var parent : reasoner.getSuperObjectProperties(p,false).getFlattened())
                if (!parent.isAnonymous()) record(p,RDFS+"subPropertyOf",parent.asOWLObjectProperty(),"객체 속성 계층");
        }
        for (OWLDataProperty p : ontology.getDataPropertiesInSignature()) {
            if (p.isBuiltIn()) continue;
            for (var parent : reasoner.getSuperDataProperties(p,false).getFlattened())
                record(p,RDFS+"subPropertyOf",parent,"데이터 속성 계층");
        }
        for (OWLNamedIndividual individual : ontology.getIndividualsInSignature()) {
            for (OWLClass cls : reasoner.getTypes(individual,false).getFlattened())
                record(individual, TYPE, cls, "개체 분류");
            for (OWLObjectProperty p : properties) {
                if (p.isBuiltIn()) continue;
                for (var target : reasoner.getObjectPropertyValues(individual,p).getFlattened())
                    record(individual,p.getIRI().toString(),target,"객체 속성 값");
            }
        }
    }

    // Test logical subsets in separate managers so that no stale classification survives.
    boolean fails(Set<OWLAxiom> axioms, OWLClass target) throws Exception {
        var manager = OWLManager.createOWLOntologyManager();
        var ontology = manager.createOntology(axioms);
        var reasoner = new ReasonerFactory().createReasoner(ontology);
        try {
            return target == null ? !reasoner.isConsistent()
                : reasoner.isConsistent() && !reasoner.isSatisfiable(target);
        } finally {
            reasoner.dispose();
            manager.removeOntology(ontology);
        }
    }

    void explain(OWLOntology ontology, String iri) throws Exception {
        OWLClass target = iri.isEmpty() ? null
            : ontology.getOWLOntologyManager().getOWLDataFactory().getOWLClass(IRI.create(iri));
        var axioms = new LinkedHashSet<OWLAxiom>(ontology.getLogicalAxioms());
        if (axioms.size() > 150)
            throw new IllegalArgumentException("원인 분석은 논리 공리 150개까지 지원합니다.");
        if (!fails(axioms, target))
            throw new IllegalArgumentException("지정한 모순을 확인할 수 없습니다.");
        for (var axiom : new ArrayList<>(axioms)) {
            axioms.remove(axiom);
            if (!fails(axioms, target)) axioms.add(axiom);
        }
        result.put("axioms", axioms.stream().map(Object::toString).sorted().toList());
    }

    void run(String[] args) throws Exception {
        String text = new String(System.in.readAllBytes(),StandardCharsets.UTF_8);
        var manager = OWLManager.createOWLOntologyManager();
        manager.getIRIMappers().clear();
        manager.getIRIMappers().add(iri -> IRI.create("urn:onto:imports-disabled"));
        var source = new StringDocumentSource(text, IRI.create("urn:onto:request"),
            new NTriplesDocumentFormat(), "application/n-triples");
        var ont = manager.loadOntologyFromOntologyDocument(source);
        var profile = new OWL2DLProfile().checkOntology(ont);
        if (!profile.isInProfile()) {
            result.put("error","OWL 2 DL 범위를 벗어난 공리가 있습니다. " +
                profile.getViolations().stream().limit(3).map(Object::toString).toList());
            return;
        }
        if (args.length > 0) { explain(ont, args[0]); return; }
        OWLReasoner reasoner = new ReasonerFactory().createReasoner(ont);
        try { classify(ont,reasoner); } finally { reasoner.dispose(); }
    }

    public static void main(String[] args) throws Exception {
        var job = new Reason();
        try { job.run(args); }
        catch (Exception ex) {
            job.result.clear();
            job.result.put("error",ex.getClass().getSimpleName()+" · "+String.valueOf(ex.getMessage()));
        }
        new ObjectMapper().writeValue(System.out,job.result);
    }
}
