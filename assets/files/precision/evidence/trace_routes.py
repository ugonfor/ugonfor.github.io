"""Copy to source/ in the extracted operators bundle. Run after source/fetch.py.
Usage: python source/trace_routes.py > route-pairs.csv
This replays both independent interventions in holdout.py, preserving their
respective controls. It only exports score pairs for positions that switched
in both experiments on the recorded CPU. Top-k tie breaking may vary by backend.
"""
import csv
import sys
from block import B, T, CACHE, DATA, Block, F, Tokenizer, bf, changed, rms, route, torch
from holdout import second_rows


@torch.no_grad()
def collect():
    tok = Tokenizer.from_file(str(CACHE / 'tokenizer.json'))
    with open(DATA / 'holdout.csv') as handle:
        panel = list(csv.DictReader(handle))
    records = []
    for batch, (offsets, ids) in enumerate(second_rows()):
        model = Block('Release', ids)
        u = rms(bf(model.res), 1.)
        scores = {
            'direct': model.logits,
            'gate_cast': bf(model.logits),
            'late': F.linear(bf(u * model.scale), model.gate),
            'early': F.linear(bf(bf(u) * model.scale), model.gate),
        }
        results = {name: route(values) for name, values in scores.items()}
        direct, cast, late, early = results.values()
        checks = {
            'swap': changed(direct[0], cast[0]),
            'cast_tie': cast[1],
            'rms': changed(late[0], early[0]),
            'rms_tie': late[1] | early[1],
        }
        subset = panel[batch * B * T:(batch + 1) * B * T]
        for field, values in checks.items():
            assert values.int().tolist() == [int(r[field]) for r in subset], field
        for j in (checks['swap'] & checks['rms']).nonzero().flatten().tolist():
            row = subset[j]
            block, pos = divmod(j, T)
            assert int(row['source_index']) == int(offsets[block, pos])
            assert int(row['token']) == int(ids[block, pos])
            prefix = ids[block, max(0, pos - 5):pos].tolist()
            record = dict(block=int(row['block']), position=pos, source_index=int(row['source_index']),
                          context=tok.decode(prefix).replace('\n', '↵'), token=tok.decode([int(row['token'])]).replace('\n', '↵'))
            for name, vals in scores.items():
                ranking = vals[j].topk(10)
                pair = ranking.indices[7:9].tolist()
                chosen = set(results[name][0][j].tolist())
                for i, expert in enumerate(pair):
                    rank = str(i + 8)
                    record[f'{name}_id{rank}'] = expert
                    record[f'{name}_score{rank}'] = float(vals[j, expert])
                    record[f'{name}_kept{rank}'] = int(expert in chosen)
                record[f'{name}_isolated'] = int(ranking.values[6] > ranking.values[7] and ranking.values[8] > ranking.values[9])
            records.append(record)
    return records


if __name__ == '__main__':
    cases = collect()
    writer = csv.DictWriter(sys.stdout, fieldnames=cases[0].keys(), lineterminator='\n')
    writer.writeheader()
    writer.writerows(cases)
