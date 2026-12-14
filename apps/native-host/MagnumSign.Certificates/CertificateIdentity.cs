using System.Formats.Asn1;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.RegularExpressions;

namespace MagnumSign.Certificates;

internal sealed partial record CertificateIdentity(string Name, string? Document, string? Company, string? Responsible,
    string[] Policies, string Type, bool SigningPolicy, bool ExcludedPolicy)
{
    private const string PolicyPrefix = "2.16.76.1.2.";
    private const string Person = "2.16.76.1.3.1", Representative = "2.16.76.1.3.2", Entity = "2.16.76.1.3.3";
    private static readonly Asn1Tag ContextZero = new(TagClass.ContextSpecific, 0, isConstructed: true);

    internal static CertificateIdentity Read(X509Certificate2 cert)
    {
        var policies = PolicyOids(cert.Extensions["2.5.29.32"]).ToArray();
        var classes = policies.Where(p => p.StartsWith(PolicyPrefix, StringComparison.Ordinal))
            .Select(p => p[PolicyPrefix.Length..].Split('.'))
            .Select(parts => parts.Length == 2 && parts[0] is "1" or "2" or "3" or "4" ? "A" + parts[0] : null)
            .Distinct().ToArray();
        bool signingPolicy = classes is [not null];
        var type = signingPolicy ? classes[0]! : "Desconhecido";
        var fields = cert.SubjectName.EnumerateRelativeDistinguishedNames()
            .Where(rdn => !rdn.HasMultipleElements)
            .Select(rdn => (Oid: rdn.GetSingleElementType().Value, Value: rdn.GetSingleElementValue())).ToArray();
        string? Attribute(string oid) => fields.FirstOrDefault(f => f.Oid == oid).Value;
        var cn = Attribute("2.5.4.3") ?? cert.GetNameInfo(X509NameType.SimpleName, false);
        var name = Redact(DocumentSuffix().Replace(cn, "")).Trim();
        var san = ReadOtherNames(cert.Extensions["2.5.29.17"]);
        string? cpf = san.GetValueOrDefault(Person) is { Length: >= 19 } data ? data.Substring(8, 11) : null;
        string? cnpj = san.GetValueOrDefault(Entity);
        string? responsible = san.GetValueOrDefault(Representative);
        bool hasIcpOids = classes.Length > 0 || san.Count > 0;

        // In the newer profiles the subject serialNumber replaces or accompanies otherName.
        // It is NOT the serial number of the certificate itself. Never extract document numbers from CN.
        if (hasIcpOids && Attribute("2.5.4.5") is { } serial)
        {
            if (serial.Length == 11) cpf = cpf == null || cpf == serial ? serial : null;
            if (serial.Length == 14) cnpj = cnpj == null || cnpj == serial ? serial : null;
        }

        bool entity = ValidNumber(cnpj, true), person = ValidNumber(cpf, false);
        string? document = (entity, person) switch
        {
            (true, false) => $"CNPJ **.{cnpj![2..5]}.{cnpj[5..8]}/****-**",
            (false, true) => $"CPF ***.{cpf![3..6]}.{cpf[6..9]}-**",
            _ => null
        };

        // A CPF/CNPJ alone is not proof of an RFB product. Require the declared OU too.
        if (document != null && signingPolicy)
        {
            string label = entity ? "e-CNPJ" : "e-CPF";
            if (fields.Any(f => f.Oid == "2.5.4.11" && f.Value?.Contains(label, StringComparison.OrdinalIgnoreCase) == true))
                type += " · " + label;
        }

        return new(name, document, entity && !person ? name : null,
            entity && !string.IsNullOrWhiteSpace(responsible) ? Redact(responsible) : null, policies,
            type, signingPolicy, classes.Length > 0 && !signingPolicy);
    }

    internal static IEnumerable<string> PolicyOids(X509Extension? extension)
    {
        if (extension == null) yield break;
        var der = new AsnReader(extension.RawData, AsnEncodingRules.DER);
        var list = der.ReadSequence();
        der.ThrowIfNotEmpty();
        while (list.HasData)
        {
            var policy = list.ReadSequence();
            yield return policy.ReadObjectIdentifier();
            if (policy.HasData) _ = policy.ReadSequence(); // Optional policyQualifiers.
            policy.ThrowIfNotEmpty();
        }
    }

    private static Dictionary<string, string> ReadOtherNames(X509Extension? extension)
    {
        var fields = new Dictionary<string, string>(StringComparer.Ordinal);
        if (extension == null) return fields;
        var der = new AsnReader(extension.RawData, AsnEncodingRules.DER);
        var names = der.ReadSequence();
        der.ThrowIfNotEmpty();
        while (names.HasData)
        {
            if (names.PeekTag() != ContextZero)
            {
                _ = names.ReadEncodedValue();
                continue;
            }
            var other = names.ReadSequence(ContextZero);
            var oid = other.ReadObjectIdentifier();
            if (oid is not (Person or Entity or Representative)) continue;
            var value = other.ReadSequence(ContextZero);
            other.ThrowIfNotEmpty();
            var tag = value.PeekTag();
            if (tag.TagClass != TagClass.Universal) continue;
            string? text = (UniversalTagNumber)tag.TagValue switch
            {
                UniversalTagNumber.OctetString => Encoding.UTF8.GetString(value.ReadOctetString()),
                UniversalTagNumber.NumericString or UniversalTagNumber.PrintableString or UniversalTagNumber.UTF8String
                    or UniversalTagNumber.IA5String or UniversalTagNumber.BMPString
                    => value.ReadCharacterString((UniversalTagNumber)tag.TagValue),
                _ => null
            };
            if (text == null) continue;
            value.ThrowIfNotEmpty();
            if (!fields.TryAdd(oid, text.TrimEnd('\0', ' ')))
                throw new AsnContentException("Atributo de identificação duplicado.");
        }
        return fields;
    }

    // A malformed or missing identifier must not become a plausible-looking number in the stamp.
    internal static bool ValidNumber(string? value, bool cnpj)
    {
        if (value == null || value.Length != (cnpj ? 14 : 11) || value.All(c => c == value[0])) return false;
        int length = value.Length - 2;
        for (int i = 0; i < value.Length; i++)
            if (!char.IsAsciiDigit(value[i]) && !(cnpj && i < length && char.IsAsciiLetterUpper(value[i]))) return false;

        // Modulo 11. Receita's alphanumeric CNPJ assigns the value ASCII - 48 to each character.
        for (int check = length; check < value.Length; check++)
        {
            int sum = 0;
            for (int i = 0; i < check; i++)
            {
                int weight = cnpj ? 2 + (check - 1 - i) % 8 : check + 1 - i;
                sum += (value[i] - '0') * weight;
            }
            int digit = sum % 11 < 2 ? 0 : 11 - sum % 11;
            if (value[check] - '0' != digit) return false;
        }
        return true;
    }

    internal static string Redact(string text)
    {
        var clean = string.Concat(text.Where(ch => !char.IsControl(ch) &&
            char.GetUnicodeCategory(ch) is not (System.Globalization.UnicodeCategory.Format or
                System.Globalization.UnicodeCategory.LineSeparator or System.Globalization.UnicodeCategory.ParagraphSeparator)));
        return DocumentInText().Replace(clean, "***");
    }

    [GeneratedRegex(@"[A-Z0-9]{2}\.?[A-Z0-9]{3}\.?[A-Z0-9]{3}/?[A-Z0-9]{4}-?[0-9]{2}|[0-9]{3}\.?[0-9]{3}\.?[0-9]{3}-?[0-9]{2}", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex DocumentInText();

    [GeneratedRegex(@"\s*:\s*(?:[A-Z0-9]{2}\.?[A-Z0-9]{3}\.?[A-Z0-9]{3}/?[A-Z0-9]{4}-?[0-9]{2}|[0-9]{3}\.?[0-9]{3}\.?[0-9]{3}-?[0-9]{2})\s*$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex DocumentSuffix();
}
