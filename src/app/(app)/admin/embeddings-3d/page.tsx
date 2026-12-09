'use client';

import dynamic from 'next/dynamic';
import { Box } from '@/components/ui/icons';
import { PageHeader } from '@/components/ui/atoms';

const AdminEmbeddingViz3D = dynamic(
  () => import('@/components/admin/embedding-viz-3d'),
  {
    ssr: false,
    loading: () => <div className="ui-table__state">Cargando visor 3D…</div>,
  },
);

export default function AdminEmbeddings3DPage() {
  return (
    <div>
      <PageHeader
        icon={<Box size={22} />}
        title="Embeddings 3D"
        subtitle="Mapa del conocimiento de los agentes: cada punto es un fragmento (o un documento) y las líneas unen los más parecidos. Arrastra para rotar, rueda para acercar, clic en un punto para ver de dónde sale."
      />
      <AdminEmbeddingViz3D />
    </div>
  );
}
