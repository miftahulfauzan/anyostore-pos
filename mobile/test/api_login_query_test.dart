import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:pos_pakaian_mobile/src/api_client.dart';

void main() {
  test('loginPassword dan loginPin mempertahankan query ?mobile=1', () async {
    final uris = <Uri>[];
    final client = MockClient((request) async {
      uris.add(request.url);
      return http.Response(
        jsonEncode({
          'success': true,
          'data': {
            'user': {'id': 1, 'name': 'Owner', 'role': 'owner'},
            'accessToken': 'acc-token',
            'refreshToken': 'ref-token',
          },
        }),
        200,
        headers: {'content-type': 'application/json'},
      );
    });

    final api = ApiClient(
      baseUrl: 'https://anyostore.id/api',
      httpClient: client,
    );
    await api.loginPassword('owner@example.com', 'secret123');
    await api.loginPin('owner@example.com', '123456');

    expect(uris.length, 2);
    expect(uris[0].queryParameters['mobile'], '1');
    expect(uris[1].queryParameters['mobile'], '1');
  });
}
