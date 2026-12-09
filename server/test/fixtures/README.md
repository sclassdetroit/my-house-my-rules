TEST-ONLY certificates. A fake "Apple" root -> intermediate -> leaf chain (with Apple's StoreKit certificate
extension OIDs) so the tests can sign StoreKit-style JWS transactions and run them through Apple's real verifier.
The key here signs nothing real and is trusted only by the tests. The production server trusts only server/certs/.
