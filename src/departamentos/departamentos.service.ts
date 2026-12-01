import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateDepartamentoDto } from './dto/create-departamento.dto';
import { UpdateDepartamentoDto } from './dto/update-departamento.dto';
import { generarCodigoDepartamento } from './utils/codigo-departamento.utils';

@Injectable()
export class DepartamentosService {
  constructor(private readonly prisma: PrismaService) {}

  // Helper para normalizar el piso (acepta numeros y letras: "1", "PB", "MZ", etc.)
  private normalizarPiso(piso: string | number | null | undefined, fallback = '1'): string {
    if (piso === undefined || piso === null) return fallback;
    const limpio = String(piso).trim().toUpperCase().replace(/\s+/g, '');
    return limpio || fallback;
  }

  // Helper para convertir BigInt y Decimal a tipos JSON compatibles y asegurar valores por defecto
  private formatDepartamento(dep: any) {
    if (!dep) return null;
    return {
      ...dep,
      id_departamento: Number(dep.id_departamento),
      id_edificio: dep.id_edificio ? Number(dep.id_edificio) : null,
      codigo: dep.codigo || null,
      precio_alquiler: dep.precio_alquiler ? Number(dep.precio_alquiler) : 0,
      banos: dep.banos ? Number(dep.banos) : 1,
      habitaciones: dep.habitaciones ? Number(dep.habitaciones) : 1,
      piso: dep.piso ? String(dep.piso) : '1',
      numero_llaves:
        dep.numero_llaves !== null && dep.numero_llaves !== undefined
          ? Number(dep.numero_llaves)
          : 1,
    };
  }

  // Helper para serializar fotos de departamento
  private formatFoto(foto: any) {
    if (!foto) return null;
    return {
      ...foto,
      id_departamento_foto: Number(foto.id_departamento_foto),
      id_departamento: foto.id_departamento ? Number(foto.id_departamento) : null,
    };
  }

  // Creacion de unidad con generacion y validacion de codigo unico
  async create(dto: CreateDepartamentoDto) {
    const idEdificioNum = dto.id_edificio ? Number(dto.id_edificio) : null;
    const pisoStr = this.normalizarPiso(dto.piso, '1');
    const numeroLimpio = dto.numero_departamento.trim();
    const bloqueLimpio = dto.bloque || null;

    // 1. Consultar el edificio para extraer su inicial oficial
    const edificio = idEdificioNum
      ? await this.prisma.edificio.findUnique({
          where: { id_edificio: idEdificioNum },
        })
      : null;

    const codigoGenerado = generarCodigoDepartamento({
      nombreEdificio: edificio?.nombre,
      piso: pisoStr,
      numeroDepartamento: numeroLimpio,
      bloque: bloqueLimpio,
    });

    // 2. Verificar que el codigo no este duplicado en la base de datos
    const existente = await this.prisma.departamento.findFirst({
      where: { codigo: codigoGenerado },
    });

    if (existente) {
      throw new ConflictException(
        `Ya existe una unidad registrada con el código "${codigoGenerado}" (Edificio, piso, número y bloque duplicados).`,
      );
    }

    // 3. Persistir departamento con codigo unico
    const departamento = await this.prisma.departamento.create({
      data: {
        id_edificio: idEdificioNum,
        codigo: codigoGenerado,
        piso: pisoStr,
        numero_departamento: numeroLimpio,
        bloque: bloqueLimpio,
        medidor_agua: dto.medidor_agua || 'NO_TIENE',
        medidor_luz: dto.medidor_luz || 'NO_TIENE',
        tipo_inmueble: dto.tipo_inmueble || 'DEPARTAMENTO',
        estado: dto.estado || 'DISPONIBLE',
        habitaciones: dto.habitaciones !== undefined ? Number(dto.habitaciones) : 1,
        banos: dto.banos !== undefined ? Number(dto.banos) : 1,
        numero_llaves: dto.numero_llaves !== undefined ? Number(dto.numero_llaves) : 1,
        precio_alquiler: dto.precio_alquiler !== undefined ? Number(dto.precio_alquiler) : 0,
        observaciones: dto.observaciones?.trim() || null,
      },
    });

    return this.formatDepartamento(departamento);
  }

  // Consulta de todas las unidades con filtro opcional por edificio
  async findAll(idEdificio?: number) {
    const where: any = {};
    if (idEdificio) {
      where.id_edificio = Number(idEdificio);
    }

    const deptos = await this.prisma.departamento.findMany({
      where,
      orderBy: [{ piso: 'asc' }, { numero_departamento: 'asc' }],
    });

    return deptos.map((d) => this.formatDepartamento(d));
  }

  // Consulta de un departamento por identificador unico
  async findOne(id: number) {
    const depto = await this.prisma.departamento.findUnique({
      where: { id_departamento: BigInt(id) },
    });

    if (!depto) {
      throw new NotFoundException(`Departamento #${id} no encontrado`);
    }

    return this.formatDepartamento(depto);
  }

  // Actualizacion parcial de campos de la unidad validando unicidad de codigo
  async update(id: number, dto: UpdateDepartamentoDto) {
    const actual = await this.findOne(id);

    const idEdificioFinal =
      dto.id_edificio !== undefined ? Number(dto.id_edificio) : actual.id_edificio;
    const pisoFinal =
      dto.piso !== undefined ? this.normalizarPiso(dto.piso, '1') : actual.piso;
    const numeroFinal = dto.numero_departamento
      ? dto.numero_departamento.trim()
      : actual.numero_departamento;
    const bloqueFinal = dto.bloque !== undefined ? dto.bloque : actual.bloque;

    const edificio = idEdificioFinal
      ? await this.prisma.edificio.findUnique({
          where: { id_edificio: idEdificioFinal },
        })
      : null;

    const codigoNuevo = generarCodigoDepartamento({
      nombreEdificio: edificio?.nombre,
      piso: pisoFinal,
      numeroDepartamento: numeroFinal,
      bloque: bloqueFinal,
    });

    // Verificar que otra unidad distinta no tenga ya ese mismo codigo
    const duplicado = await this.prisma.departamento.findFirst({
      where: {
        codigo: codigoNuevo,
        id_departamento: { not: BigInt(id) },
      },
    });

    if (duplicado) {
      throw new ConflictException(
        `No se puede guardar: el código "${codigoNuevo}" ya pertenece a otra unidad registrada.`,
      );
    }

    const updated = await this.prisma.departamento.update({
      where: { id_departamento: BigInt(id) },
      data: {
        ...(dto.id_edificio !== undefined && { id_edificio: Number(dto.id_edificio) }),
        codigo: codigoNuevo,
        ...(dto.piso !== undefined && { piso: pisoFinal }),
        ...(dto.numero_departamento && { numero_departamento: numeroFinal }),
        ...(dto.bloque !== undefined && { bloque: dto.bloque }),
        ...(dto.medidor_agua !== undefined && { medidor_agua: dto.medidor_agua }),
        ...(dto.medidor_luz !== undefined && { medidor_luz: dto.medidor_luz }),
        ...(dto.tipo_inmueble !== undefined && { tipo_inmueble: dto.tipo_inmueble }),
        ...(dto.estado !== undefined && { estado: dto.estado }),
        ...(dto.habitaciones !== undefined && { habitaciones: Number(dto.habitaciones) }),
        ...(dto.banos !== undefined && { banos: Number(dto.banos) }),
        ...(dto.numero_llaves !== undefined && { numero_llaves: Number(dto.numero_llaves) }),
        ...(dto.precio_alquiler !== undefined && { precio_alquiler: Number(dto.precio_alquiler) }),
        ...(dto.observaciones !== undefined && {
          observaciones: dto.observaciones?.trim() || null,
        }),
        updated_date: new Date(),
      },
    });

    return this.formatDepartamento(updated);
  }

  // Eliminacion fisica de la unidad
  async remove(id: number) {
    await this.findOne(id);
    await this.prisma.departamento.delete({
      where: { id_departamento: BigInt(id) },
    });

    return { message: `Departamento #${id} eliminado exitosamente` };
  }

  // Registro en lote de fotografias asociadas al departamento
  async guardarFotos(idDepartamento: number, fotosData: { url: string; id_publico: string }[]) {
    await this.findOne(idDepartamento);

    const registros = await Promise.all(
      fotosData.map((foto) =>
        this.prisma.departamento_foto.create({
          data: {
            id_departamento: BigInt(idDepartamento),
            url: foto.url,
            id_publico: foto.id_publico,
            estado: 'ACTIVO',
          },
        }),
      ),
    );

    return registros.map((r) => this.formatFoto(r));
  }

  // Obtencion de fotografias activas de una unidad
  async obtenerFotosPorDepartamento(idDepartamento: number) {
    const fotos = await this.prisma.departamento_foto.findMany({
      where: {
        id_departamento: BigInt(idDepartamento),
        estado: 'ACTIVO',
      },
      orderBy: {
        id_departamento_foto: 'desc',
      },
    });

    return fotos.map((f) => this.formatFoto(f));
  }

  // Desactivacion logica (soft delete) de una fotografia
  async eliminarFoto(idFoto: number) {
    const foto = await this.prisma.departamento_foto.findUnique({
      where: { id_departamento_foto: BigInt(idFoto) },
    });

    if (!foto) {
      throw new NotFoundException(`Foto #${idFoto} no encontrada`);
    }

    const fotoActualizada = await this.prisma.departamento_foto.update({
      where: { id_departamento_foto: BigInt(idFoto) },
      data: {
        estado: 'INACTIVO',
        updated_date: new Date(),
      },
    });

    return this.formatFoto(fotoActualizada);
  }
}