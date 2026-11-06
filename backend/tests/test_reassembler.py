from backend.ble.reassembler import BleNotifyReassembler


def frag(flags, total, off, data):
    return bytes([flags]) + total.to_bytes(2, "little") + off.to_bytes(2, "little") + data


BIG = bytes(range(256)) * 2 + b"xyz"            # 515 B, three fragments
SINGLE = b"\x01" + b"A" * 172                     # one-fragment angle packet


def test_single_fragment_between_fragments_keeps_both():
    r, out = BleNotifyReassembler(), []
    for f in (frag(0x01, len(BIG), 0, BIG[:239]), frag(0x03, len(SINGLE), 0, SINGLE),
              frag(0x00, len(BIG), 239, BIG[239:478]), frag(0x02, len(BIG), 478, BIG[478:])):
        out += list(r.feed(f))
    assert out == [SINGLE, BIG]


def test_missing_fragment_drops_packet():
    r = BleNotifyReassembler()
    out = list(r.feed(frag(0x01, len(BIG), 0, BIG[:239]))) + list(r.feed(frag(0x02, len(BIG), 478, BIG[478:])))
    assert out == []


def test_old_import_path_still_works():
    import bleNotifyReassembler
    assert bleNotifyReassembler.BleNotifyReassembler is BleNotifyReassembler
